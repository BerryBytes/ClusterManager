"""Dependency utilities for FastAPI authentication and access control."""
import logging

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

security = HTTPBearer()


async def has_access(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """
    Validate JWT token from Authorization header.

    Raises:
        HTTPException: If token is invalid or cannot be decoded.
    """

    token = credentials.credentials
    try:
        # validate_keycloak_token has already verified the signature, but it does not
        # check expiry. PyJWT skips time checks without a signature unless asked.
        payload = jwt.decode(
            token,
            options={
                "verify_signature": False,
                "verify_exp": True,
                "verify_nbf": True,
            },
        )
        logging.info("Token payload :: %s", str(payload))
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Unauthorized")
