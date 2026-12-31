// Summarises the per-service Trivy reports from sbom-scan.sh and alerts Google Chat if any
// service has HIGH or CRITICAL findings, or could not be scanned.
// Usage: GCHAT_WEBHOOK_URL=... node scripts/notify-gchat.mjs <report-dir>
import fs from 'node:fs';
import path from 'node:path';

// Google Chat allows at most 100 widgets and 32 KB per message
const MAX_PACKAGES = 60;
const PACKAGES_SHOWN_COLLAPSED = 3;
const SEVERITIES = ['CRITICAL', 'HIGH'];
const COLORS = { CRITICAL: '#C5221F', HIGH: '#E37400' };

const countOf = (findings, severity) => findings.filter((f) => f.severity === severity).length;

const describeCounts = (findings) =>
  SEVERITIES.map((s) => `${countOf(findings, s)} ${s.toLowerCase()}`).join(', ');

function readFindings(reportPath) {
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  if (!report.SchemaVersion) throw new Error(`${reportPath} is not a Trivy JSON report`);

  const unique = new Map();
  for (const v of (report.Results ?? []).flatMap((r) => r.Vulnerabilities ?? [])) {
    if (!SEVERITIES.includes(v.Severity)) continue;
    unique.set(`${v.VulnerabilityID}|${v.PkgName}|${v.InstalledVersion}`, {
      id: v.VulnerabilityID,
      severity: v.Severity,
      pkg: v.PkgName,
      installed: v.InstalledVersion,
      fixed: v.FixedVersion || 'no fix yet',
    });
  }
  return [...unique.values()].sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      a.pkg.localeCompare(b.pkg) ||
      a.id.localeCompare(b.id)
  );
}

function readServices(reportDir) {
  const suffix = '.report.json';
  const services = fs
    .readdirSync(reportDir)
    .filter((file) => file.endsWith(suffix))
    .map((file) => ({
      name: file.slice(0, -suffix.length),
      findings: readFindings(path.join(reportDir, file)),
    }));
  const failedPath = path.join(reportDir, 'failed.txt');
  const failed = fs.existsSync(failedPath)
    ? fs.readFileSync(failedPath, 'utf8').split('\n').filter(Boolean)
    : [];
  if (!services.length && !failed.length) throw new Error(`No reports found in ${reportDir}`);

  // Worst service first
  services.sort(
    (a, b) =>
      countOf(b.findings, 'CRITICAL') - countOf(a.findings, 'CRITICAL') ||
      countOf(b.findings, 'HIGH') - countOf(a.findings, 'HIGH') ||
      a.name.localeCompare(b.name)
  );
  return { services, failed };
}

function buildSummary({ services, failed }) {
  const lines = [`## SBOM scan: ${describeCounts(services.flatMap((s) => s.findings))}`, ''];
  for (const name of failed) lines.push(`**${name}: could not be scanned, see the log**`, '');
  for (const { name, findings } of services) {
    lines.push(`### ${name}: ${findings.length ? describeCounts(findings) : 'clean'}`, '');
    if (!findings.length) continue;
    lines.push(
      '| Severity | Package | Installed | Fixed in | ID |',
      '| --- | --- | --- | --- | --- |',
      ...findings.map(
        (f) => `| ${f.severity} | ${f.pkg} | ${f.installed} | ${f.fixed} | ${f.id} |`
      ),
      ''
    );
  }
  return lines.join('\n');
}

const parseVersion = (version) =>
  version
    .replace(/^v/, '')
    .split(/[.+-]/)
    .map((n) => parseInt(n, 10) || 0);

function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
}

const major = (version) => parseVersion(version)[0];

// Lowest version that fixes every finding. Fixes are listed per major version ("8.3.7, 7.3.8"),
// so a candidate must reach the fix within its own major, or be on a newer major than all of them.
function findUpgrade(installed, findings) {
  const fixes = findings.map((f) =>
    f.fixed
      .split(',')
      .map((v) => v.trim())
      .filter((v) => /^v?\d/.test(v))
  );
  if (fixes.some((list) => !list.length)) return null;
  return (
    [...new Set(fixes.flat())]
      .filter((v) => compareVersions(v, installed) > 0)
      .sort(compareVersions)
      .find((v) =>
        fixes.every(
          (list) =>
            list.some((f) => major(f) === major(v) && compareVersions(v, f) >= 0) ||
            list.every((f) => major(f) < major(v))
        )
      ) ?? null
  );
}

function groupByPackage(findings) {
  const groups = new Map();
  for (const f of findings) {
    const key = `${f.pkg}@${f.installed}`;
    if (!groups.has(key)) groups.set(key, { pkg: f.pkg, installed: f.installed, findings: [] });
    groups.get(key).findings.push(f);
  }
  // Findings are already sorted, so packages with critical issues come first
  return [...groups.values()].map((g) => ({
    ...g,
    severity: g.findings[0].severity,
    upgrade: findUpgrade(g.installed, g.findings),
  }));
}

const escapeHtml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function countColumn(label, count, color) {
  return {
    horizontalAlignment: 'CENTER',
    widgets: [
      { textParagraph: { text: `<font color="${color}"><b>${count}</b></font><br>${label}` } },
    ],
  };
}

function statusWidget(icon, label, text) {
  return {
    decoratedText: {
      startIcon: { materialIcon: { name: icon } },
      topLabel: label,
      text: escapeHtml(text),
      wrapText: true,
    },
  };
}

function packageWidget({ pkg, installed, severity, upgrade, findings }) {
  const counts = SEVERITIES.map((s) => [countOf(findings, s), s])
    .filter(([count]) => count)
    .map(([count, s]) => `${count} ${s.toLowerCase()}`)
    .join(', ');
  const fix = upgrade ? `Upgrade to <b>${escapeHtml(upgrade)}</b>` : 'No complete fix yet';
  return {
    decoratedText: {
      startIcon: { materialIcon: { name: severity === 'CRITICAL' ? 'error' : 'warning' } },
      text: `<b>${escapeHtml(pkg)}</b> ${escapeHtml(installed)}<br>${fix}`,
      bottomLabel: counts,
      wrapText: true,
    },
  };
}

function serviceSection({ name, findings }, maxPackages) {
  const groups = groupByPackage(findings);
  const widgets = groups.slice(0, maxPackages).map(packageWidget);
  if (groups.length > maxPackages) {
    const hidden = groups.length - maxPackages;
    widgets.push({ textParagraph: { text: `…and ${hidden} more in the full report` } });
  }
  const color = COLORS[groups[0].severity];
  return {
    header: `<font color="${color}"><b>${escapeHtml(name)}</b></font>: ${describeCounts(findings)}`,
    collapsible: widgets.length > PACKAGES_SHOWN_COLLAPSED,
    uncollapsibleWidgetsCount: Math.min(widgets.length, PACKAGES_SHOWN_COLLAPSED),
    widgets,
  };
}

function buildMessage({ services, failed }) {
  const { GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID } = process.env;
  const all = services.flatMap((s) => s.findings);
  const affected = services.filter((s) => s.findings.length);
  const clean = services.filter((s) => !s.findings.length);
  const names = (list) => list.map((s) => s.name).join(', ');
  const date = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kathmandu',
  });

  const overview = [
    {
      columns: {
        columnItems: [
          countColumn('Critical', countOf(all, 'CRITICAL'), COLORS.CRITICAL),
          countColumn('High', countOf(all, 'HIGH'), COLORS.HIGH),
        ],
      },
    },
  ];
  if (affected.length) overview.push(statusWidget('warning', 'Needs attention', names(affected)));
  if (clean.length) overview.push(statusWidget('check_circle', 'Clean', names(clean)));
  if (failed.length) overview.push(statusWidget('error', 'Could not scan', failed.join(', ')));

  const maxPackages = Math.max(1, Math.floor(MAX_PACKAGES / (affected.length || 1)));
  const sections = [{ widgets: overview }, ...affected.map((s) => serviceSection(s, maxPackages))];
  if (GITHUB_RUN_ID) {
    const url = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
    sections.push({
      widgets: [
        { buttonList: { buttons: [{ text: 'View full report', onClick: { openLink: { url } } }] } },
      ],
    });
  }

  const subtitle = `${GITHUB_REPOSITORY || 'ClusterManager'} • ${date}`;
  return {
    cardsV2: [
      {
        cardId: 'sbom-scan',
        card: { header: { title: 'SBOM security scan', subtitle }, sections },
      },
    ],
  };
}

async function sendToChat(message) {
  const url = process.env.GCHAT_WEBHOOK_URL;
  if (!url) throw new Error('GCHAT_WEBHOOK_URL is not set, so the alert was not sent');

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    // The webhook URL contains a secret token, so never print the original error
    throw new Error(`Could not reach Google Chat (${err.cause?.code || err.name})`);
  }
  if (!response.ok) {
    const reason = (await response.json().catch(() => null))?.error?.message ?? 'no reason given';
    throw new Error(`Google Chat rejected the alert: HTTP ${response.status} (${reason})`);
  }
}

try {
  const reportDir = process.argv[2];
  if (!reportDir) throw new Error('Usage: node scripts/notify-gchat.mjs <report-dir>');

  const scan = readServices(reportDir);
  const findings = scan.services.flatMap((s) => s.findings);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, buildSummary(scan));
  }

  if (findings.length || scan.failed.length) {
    await sendToChat(buildMessage(scan));
    console.log(
      `Alert sent to Google Chat: ${describeCounts(findings)}, ${scan.failed.length} not scanned`
    );
  } else {
    console.log('No HIGH or CRITICAL vulnerabilities found; no alert sent.');
  }
} catch (err) {
  console.error(`::error::${err.message}`);
  process.exitCode = 1;
}
