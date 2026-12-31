# Stage 1: Build the application
FROM golang:1.26 AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 GOOS=linux go build -o main

FROM alpine:3.25

# Security fixes released after the base image was built
RUN apk upgrade --no-cache

WORKDIR /app
COPY --from=builder /app/main .
USER 10001
CMD ["./main"]
