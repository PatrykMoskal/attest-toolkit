#!/usr/bin/env python3
"""Generate docs/server-nonce-guide.pdf (run from repo root)."""
from __future__ import annotations

import math
import os
from pathlib import Path

from reportlab.lib.colors import HexColor, black, white
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "server-nonce-guide.pdf"

W, H = letter
BLUE = HexColor("#2563EB")
LIGHT = HexColor("#EFF6FF")
GREEN = HexColor("#059669")
ORANGE = HexColor("#EA580C")
GRAY = HexColor("#64748B")
RED = HexColor("#DC2626")


def draw_box(
    c: canvas.Canvas,
    x: float,
    y: float,
    w: float,
    h: float,
    text: str,
    *,
    fill=LIGHT,
    stroke=BLUE,
    fontsize: float = 10,
) -> None:
    c.setFillColor(fill)
    c.setStrokeColor(stroke)
    c.setLineWidth(1.2)
    c.roundRect(x, y, w, h, 6, stroke=1, fill=1)
    c.setFillColor(black)
    c.setFont("Helvetica", fontsize)
    lines = text.split("\n")
    ty = y + h / 2 + (len(lines) - 1) * fontsize * 0.35
    for line in lines:
        c.drawCentredString(x + w / 2, ty, line)
        ty -= fontsize * 1.15


def arrow(c: canvas.Canvas, x1: float, y1: float, x2: float, y2: float) -> None:
    c.setStrokeColor(GRAY)
    c.setLineWidth(1.5)
    c.line(x1, y1, x2, y2)
    ang = math.atan2(y2 - y1, x2 - x1)
    for da in (2.8, -2.8):
        c.line(
            x2,
            y2,
            x2 - 8 * math.cos(ang - da * 0.15),
            y2 - 8 * math.sin(ang - da * 0.15),
        )


def build_pdf() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(OUT), pagesize=letter)

    # Page 1
    c.setFillColor(BLUE)
    c.setFont("Helvetica-Bold", 24)
    c.drawString(0.75 * inch, H - 1.2 * inch, "Server nonce in attest-toolkit")
    c.setFillColor(black)
    c.setFont("Helvetica", 12)
    intro = [
        "A server nonce is a one-time challenge created by your API, not by the phone.",
        "Each signRequest fetches a NEW nonce, binds it into the request hash, and the server",
        "burns it after one successful verify. This stops replay and body tampering.",
    ]
    y = H - 1.8 * inch
    for line in intro:
        c.drawString(0.75 * inch, y, line)
        y -= 16

    c.setFont("Helvetica-Bold", 11)
    c.drawString(0.75 * inch, y - 10, "Who generates what")
    c.setFont("Helvetica", 11)
    y -= 28
    for who, what in [
        ("Server", "generateNonce(), store with TTL, consumeNonce() on protected routes"),
        ("Client", "GET /attest/challenge, X-Attest-Nonce, sign hash"),
    ]:
        c.setFillColor(LIGHT)
        c.rect(0.75 * inch, y - 4, 6.5 * inch, 22, fill=1, stroke=0)
        c.setFillColor(BLUE)
        c.drawString(0.85 * inch, y, who)
        c.setFillColor(black)
        c.drawString(1.5 * inch, y, what)
        y -= 28

    c.setFont("Helvetica-Oblique", 9)
    c.setFillColor(GRAY)
    c.drawString(0.75 * inch, 0.75 * inch, str(OUT.relative_to(ROOT)))
    c.showPage()

    # Page 2 — big picture
    c.setFont("Helvetica-Bold", 16)
    c.setFillColor(black)
    c.drawString(0.75 * inch, H - 0.9 * inch, "Diagram 1 — Big picture")

    sx, sy = 0.75 * inch, 4.2 * inch
    sw, sh = 2.4 * inch, 1.1 * inch
    draw_box(c, sx, sy + 1.8 * inch, sw, sh, "Your server\nNonce store")
    draw_box(
        c,
        sx + 3.3 * inch,
        sy + 1.8 * inch,
        sw,
        sh,
        "attest-native\n(RN client)",
        fill=HexColor("#F0FDF4"),
        stroke=GREEN,
    )
    arrow(c, sx + sw, sy + 2.35 * inch, sx + 3.3 * inch, sy + 2.55 * inch)
    c.setFont("Helvetica", 8)
    c.drawString(sx + sw + 0.05 * inch, sy + 2.5 * inch, "② returns nonce")
    arrow(c, sx + 3.3 * inch + sw / 2, sy + 1.8 * inch, sx + 3.3 * inch + sw / 2, sy + 1.2 * inch)
    draw_box(
        c,
        sx + 2.2 * inch,
        sy + 0.35 * inch,
        2.6 * inch,
        0.75 * inch,
        "Verify + consumeNonce",
        fill=HexColor("#FFF7ED"),
        stroke=ORANGE,
    )
    arrow(c, sx + 3.3 * inch, sy + 2.1 * inch, sx + 2.8 * inch, sy + 1.1 * inch)
    c.drawString(sx + 2.9 * inch, sy + 1.55 * inch, "③ POST + headers")
    c.drawString(sx + 0.2 * inch, sy + 2.7 * inch, "① GET /attest/challenge")

    y = 2.4 * inch
    c.setFont("Helvetica-Bold", 10)
    c.drawString(0.75 * inch, y, "Key idea")
    c.setFont("Helvetica", 10)
    for t in [
        "• Server mints nonce — clients cannot forge single-use state.",
        "• Assertion includes hash(METHOD + path + nonce + raw body).",
        "• Same nonce twice → NONCE_REUSED.",
    ]:
        y -= 14
        c.drawString(0.85 * inch, y, t)
    c.showPage()

    # Page 3 — timeline
    c.setFont("Helvetica-Bold", 16)
    c.drawString(0.75 * inch, H - 0.9 * inch, "Diagram 2 — One transfer (timeline)")
    top = H - 1.5 * inch
    steps = [
        (BLUE, "1", "App calls signRequest(POST, /transfer, body)"),
        (BLUE, "2", "Native: GET /attest/challenge"),
        (BLUE, "3", "Server: save new nonce N1 (TTL ~5 min)"),
        (GREEN, "4", "hash = SHA256(POST + /transfer + N1 + body)"),
        (GREEN, "5", "generateAssertion → X-Attest-Nonce: N1"),
        (ORANGE, "6", "POST /transfer with same body + headers"),
        (ORANGE, "7", "consumeNonce(N1) → ok; verify hash + assertion"),
        (GREEN, "8", "200 — allowed"),
    ]
    for i, (col, num, text) in enumerate(steps):
        yy = top - i * 0.62 * inch
        c.setFillColor(col)
        c.circle(0.95 * inch, yy + 4, 10, fill=1, stroke=0)
        c.setFillColor(white)
        c.setFont("Helvetica-Bold", 9)
        c.drawCentredString(0.95 * inch, yy, num)
        c.setFillColor(black)
        c.setFont("Helvetica", 11)
        c.drawString(1.2 * inch, yy, text)

    base = top - len(steps) * 0.62 * inch - 0.35 * inch
    c.setFillColor(RED)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(0.75 * inch, base, "Replay: same packet again → NONCE_REUSED → denied")
    c.showPage()

    # Page 4 — lifecycle
    c.setFont("Helvetica-Bold", 16)
    c.drawString(0.75 * inch, H - 0.9 * inch, "Diagram 3 — Nonce lifecycle")
    cx = W / 2
    sy = H - 2.2 * inch
    draw_box(c, cx - 1.2 * inch, sy, 2.4 * inch, 0.7 * inch, "Issued\n(GET /challenge)")
    draw_box(
        c,
        cx - 3 * inch,
        H - 3.7 * inch,
        1.8 * inch,
        0.65 * inch,
        "Used",
        fill=HexColor("#DCFCE7"),
        stroke=GREEN,
    )
    draw_box(
        c,
        cx + 1.2 * inch,
        H - 3.7 * inch,
        1.8 * inch,
        0.65 * inch,
        "Expired",
        fill=HexColor("#FEE2E2"),
        stroke=RED,
    )
    arrow(c, cx - 0.3 * inch, sy - 0.05 * inch, cx - 2.1 * inch, H - 3.05 * inch)
    arrow(c, cx + 0.3 * inch, sy - 0.05 * inch, cx + 2.1 * inch, H - 3.05 * inch)
    c.setFont("Helvetica", 8)
    c.drawString(cx - 1.8 * inch, H - 3.35 * inch, "verified once")
    c.drawString(cx + 1.5 * inch, H - 3.35 * inch, "unused, TTL")
    draw_box(
        c,
        cx - 1.1 * inch,
        H - 5 * inch,
        2.2 * inch,
        0.55 * inch,
        "NONCE_REUSED",
        fill=HexColor("#FEE2E2"),
        stroke=RED,
        fontsize=9,
    )
    arrow(c, cx - 2.1 * inch, H - 3.7 * inch, cx - 0.8 * inch, H - 4.45 * inch)
    c.showPage()

    # Page 5 — hash + per request
    c.setFont("Helvetica-Bold", 16)
    c.drawString(0.75 * inch, H - 0.9 * inch, "Diagram 4 — What the hash binds")
    parts = ["METHOD", "PATH", "NONCE", "RAW BODY"]
    px, py = 0.9 * inch, H - 2.3 * inch
    pw, ph = 1.35 * inch, 0.55 * inch
    for i, p in enumerate(parts):
        x = px + i * 1.45 * inch
        draw_box(c, x, py, pw, ph, p, fontsize=9)
        if i < len(parts) - 1:
            c.setFont("Helvetica-Bold", 14)
            c.drawString(x + pw + 0.02 * inch, py + 0.18 * inch, "+")

    draw_box(
        c,
        2 * inch,
        py - 1.1 * inch,
        3.5 * inch,
        0.6 * inch,
        "clientHash = SHA-256(...)",
        fill=HexColor("#FFF7ED"),
        stroke=ORANGE,
    )
    arrow(c, 3.5 * inch, py, 3.5 * inch, py - 0.5 * inch)
    draw_box(
        c,
        2 * inch,
        py - 2 * inch,
        3.5 * inch,
        0.6 * inch,
        "Assertion / Play token",
        fill=HexColor("#F0FDF4"),
        stroke=GREEN,
    )
    c.setFont("Helvetica-Bold", 11)
    c.setFillColor(black)
    c.drawString(0.75 * inch, py - 2.7 * inch, "Edit body, keep old assertion → HASH_MISMATCH")

    c.setFont("Helvetica-Bold", 16)
    c.drawString(0.75 * inch, 2.5 * inch, "Diagram 5 — New nonce every signRequest")
    draw_box(
        c,
        0.75 * inch,
        1.55 * inch,
        2 * inch,
        0.7 * inch,
        "App Attest key\n(long-lived)",
        stroke=GRAY,
        fill=HexColor("#F8FAFC"),
    )
    draw_box(c, 3 * inch, 1.7 * inch, 1.2 * inch, 0.45 * inch, "Nonce N1", fontsize=9)
    draw_box(c, 4.5 * inch, 1.7 * inch, 1.2 * inch, 0.45 * inch, "Nonce N2", fontsize=9)
    c.setFont("Helvetica", 9)
    c.drawString(3 * inch, 1.35 * inch, "transfer #1")
    c.drawString(4.5 * inch, 1.35 * inch, "transfer #2")

    c.save()
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    build_pdf()