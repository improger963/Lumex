#!/usr/bin/env python3
"""Read-only LUMEX production probe for the loopback Redis 7.4 instance.

Reports only the configuration values that decide whether the existing Redis can
safely host Laravel's separate cache database (persistence + eviction). Prints
no credential material. Usage: probe_redis.py <password>
"""
import socket
import sys


def connect(host="127.0.0.1", port=6379, timeout=5):
    sock = socket.create_connection((host, port), timeout)
    return sock, sock.makefile("rwb")


def read_line(f):
    return f.readline().strip()


def read_reply(f):
    raw = read_line(f)
    if not raw:
        return None
    tag, body = raw[:1], raw[1:]
    if tag in (b"+", b"-", b":"):
        return body.decode(errors="replace")
    if tag == b"$":
        length = int(body)
        if length == -1:
            return None
        value = f.read(length)
        f.read(2)
        return value.decode(errors="replace")
    if tag == b"*":
        return [read_reply(f) for _ in range(int(body))]
    return raw.decode(errors="replace")


def command(f, *args):
    frame = "*%d\r\n" % len(args) + "".join("$%d\r\n%s\r\n" % (len(str(a)), a) for a in args)
    f.write(frame.encode())
    f.flush()
    return read_reply(f)


def main():
    password = sys.argv[1] if len(sys.argv) > 1 else ""
    sock, f = connect()
    if password:
        print("AUTH =", command(f, "AUTH", password))
    print("PING =", command(f, "PING"))
    print("SERVER =", (command(f, "INFO", "server") or "").split("\r\n")[0])
    for key in ("maxmemory-policy", "maxmemory", "appendonly", "save", "appendfsync",
                "appendfilename", "proto-max-bulk-len"):
        print("%s =" % key, command(f, "CONFIG", "GET", key))
    print("DBSIZE(0) =", command(f, "DBSIZE"))
    client = command(f, "CLIENT", "INFO") or ""
    print("CLIENT_DB =", [p for p in client.split(" ") if p.startswith("db=")])
    sock.close()


if __name__ == "__main__":
    main()
