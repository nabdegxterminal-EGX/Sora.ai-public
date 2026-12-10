#!/usr/bin/env python3
"""
port_scanner.py - Asynchronous TCP Port Auditor & Service Discovery Engine
Outputs structured JSON results for backend integration.
"""

from __future__ import annotations
import argparse
import asyncio
import json
import socket
import sys
import time
from typing import Any, Dict, List, Optional

COMMON_SERVICES: Dict[int, str] = {
    21: "FTP",
    22: "SSH",
    23: "Telnet",
    25: "SMTP",
    53: "DNS",
    80: "HTTP",
    110: "POP3",
    111: "RPCBind",
    135: "MSRPC",
    139: "NetBIOS",
    143: "IMAP",
    443: "HTTPS",
    445: "SMB",
    993: "IMAPS",
    995: "POP3S",
    1433: "MSSQL",
    1521: "Oracle",
    3000: "Node/Dev",
    3306: "MySQL",
    3389: "RDP",
    5000: "Flask/Dev",
    5432: "PostgreSQL",
    5900: "VNC",
    6379: "Redis",
    8000: "HTTP-Alt",
    8080: "HTTP-Proxy",
    8443: "HTTPS-Alt",
    9000: "SonarQube/PHP",
    9200: "Elasticsearch",
    27017: "MongoDB"
}

DEFAULT_PORTS: List[int] = [
    21, 22, 23, 25, 53, 80, 110, 111, 135, 139, 143, 443, 445, 993, 995,
    1433, 1521, 3000, 3306, 3389, 5000, 5432, 5900, 6379, 8000, 8080, 8443, 9200, 27017
]

async def probe_port(
    ip: str,
    port: int,
    semaphore: asyncio.Semaphore,
    timeout: float = 1.0,
    banner_timeout: float = 0.8
) -> Optional[Dict[str, Any]]:
    async with semaphore:
        start_time = time.perf_counter()
        reader = None
        writer = None
        try:
            connect_coro = asyncio.open_connection(ip, port)
            reader, writer = await asyncio.wait_for(connect_coro, timeout=timeout)
            latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

            service_name = COMMON_SERVICES.get(port, "Unknown")
            banner = ""

            # Attempt banner grabbing
            try:
                trigger = b"HEAD / HTTP/1.0\r\n\r\n" if port in (80, 3000, 5000, 8000, 8080, 8443) else b"\r\n"
                writer.write(trigger)
                await writer.drain()

                raw_banner = await asyncio.wait_for(reader.read(1024), timeout=banner_timeout)
                if raw_banner:
                    banner = raw_banner.decode("utf-8", errors="replace").strip().splitlines()[0][:120]
            except Exception:
                banner = ""

            return {
                "port": port,
                "state": "open",
                "service": service_name,
                "latency_ms": latency_ms,
                "banner": banner
            }
        except (asyncio.TimeoutError, ConnectionRefusedError, OSError):
            return None
        finally:
            if writer:
                try:
                    writer.close()
                    await writer.wait_closed()
                except Exception:
                    pass

async def scan_target_async(
    target_host: str,
    ports: List[int],
    concurrency: int = 100,
    timeout: float = 1.0
) -> Dict[str, Any]:
    # Resolve target IP
    try:
        ip_addr = socket.gethostbyname(target_host)
    except socket.gaierror as err:
        return {
            "success": False,
            "target": target_host,
            "error": f"Failed to resolve host '{target_host}': {err}"
        }

    semaphore = asyncio.Semaphore(concurrency)
    start_wall = time.perf_counter()

    tasks = [probe_port(ip_addr, p, semaphore, timeout) for p in ports]
    raw_results = await asyncio.gather(*tasks, return_exceptions=False)

    open_ports = [res for res in raw_results if res is not None]
    open_ports.sort(key=lambda x: x["port"])

    elapsed = round(time.perf_counter() - start_wall, 3)

    return {
        "success": True,
        "target": target_host,
        "ip": ip_addr,
        "scanned_ports": len(ports),
        "open_count": len(open_ports),
        "elapsed_seconds": elapsed,
        "open_ports": open_ports
    }

def parse_port_argument(spec: Optional[str]) -> List[int]:
    if not spec:
        return DEFAULT_PORTS

    ports: set[int] = set()
    for item in spec.split(","):
        item = item.strip()
        if "-" in item:
            start_str, end_str = item.split("-", 1)
            start_port = int(start_str.strip())
            end_port = int(end_str.strip())
            ports.update(range(start_port, end_port + 1))
        elif item.isdigit():
            ports.add(int(item))

    # Constrain to valid TCP port bounds
    valid = [p for p in ports if 1 <= p <= 65535]
    return sorted(valid) if valid else DEFAULT_PORTS

def main() -> None:
    parser = argparse.ArgumentParser(description="Asynchronous TCP Port Scanner")
    parser.add_argument("target", help="Target IP or hostname")
    parser.add_argument("-p", "--ports", default="", help="Comma-separated ports or ranges (e.g. 22,80,1-1000)")
    parser.add_argument("-t", "--timeout", type=float, default=1.0, help="Connect timeout in seconds")
    parser.add_argument("-c", "--concurrency", type=int, default=100, help="Concurrency limit")

    args = parser.parse_args()
    port_list = parse_port_argument(args.ports)

    scan_result = asyncio.run(
        scan_target_async(
            target_host=args.target,
            ports=port_list,
            concurrency=args.concurrency,
            timeout=args.timeout
        )
    )

    sys.stdout.write(json.dumps(scan_result, indent=2) + "\n")

if __name__ == "__main__":
    main()
