#!/usr/bin/env python3
"""Verify the priceLabels i18n block: hy = pure Armenian (minus allowed tokens),
ru = pure Russian (minus allowed tokens). Also check hy/ru key parity.
Usage: python3 scripts/_i18n_verify.py [--lang hy|ru|both]
"""
import re, sys, json

FILE = "src/lib/i18n.ts"
ALLOW_LAT = re.compile(r"SKU|QR|URL|EAN|PDF|HY|RU|mm|\{\{[^}]*\}\}")

src = open(FILE, encoding="utf-8").read()

def block_range(marker_from):
    # returns (start,end) line indices for the first priceLabels block after marker
    lines = src.splitlines()
    base = next(i for i, l in enumerate(lines) if lines[i].strip() == "ru: {") if marker_from == "ru" else 0
    start = next(i for i in range(base, len(lines)) if lines[i].strip() == "priceLabels: {")
    end = next(i for i in range(start + 1, len(lines)) if lines[i].strip() == "productEditor: {")
    return lines, start, end

def values_in(lines, start, end):
    for i in range(start, end):
        for v in re.findall(r"'([^']*)'", lines[i]):
            yield i + 1, v

def check_non_armenian(lines, start, end):
    bad = 0
    for ln, v in values_in(lines, start, end):
        s = ALLOW_LAT.sub("", v)
        lat = [c for c in s if ("a" <= c <= "z" or "A" <= c <= "Z")]
        cyr = [c for c in s if 0x0400 <= ord(c) <= 0x04FF]
        if lat or cyr:
            bad += 1
            print(f"  L{ln} lat={''.join(lat)} cyr={''.join(cyr)} :: {v!r}")
    return bad

def check_non_russian(lines, start, end):
    bad = 0
    for ln, v in values_in(lines, start, end):
        s = ALLOW_LAT.sub("", v)
        lat = [c for c in s if ("a" <= c <= "z" or "A" <= c <= "Z")]
        if lat:
            bad += 1
            print(f"  L{ln} lat={''.join(lat)} :: {v!r}")
    return bad

def collect_keys(lang):
    lines, start, end = block_range("ru" if lang == "ru" else "hy")
    keys = []
    stack = []
    for i in range(start, end):
        line = lines[i].strip()
        for m in re.finditer(r"([A-Za-z_][A-Za-z0-9_]*):", lines[i]):
            # only structural keys (skip when inside a quoted value)
            before = lines[i][:m.start()]
            if before.count("'") % 2 == 1:
                continue
            keys.append(".".join(stack + [m.group(1)]))
        # track nesting crudely
        opens = line.count("{")
        # not needed for leaf parity; we compare full key token multiset
    return set(keys)

arg = sys.argv[1] if len(sys.argv) > 1 else "--lang=both"
want = arg.split("=")[1] if "=" in arg else "both"

if want in ("hy", "both"):
    lines, start, end = block_range("hy")
    n = check_non_armenian(lines, start, end)
    print(f"[hy] corrupt values: {n}")
if want in ("ru", "both"):
    try:
        lines, start, end = block_range("ru")
    except StopIteration:
        print("[ru] block NOT FOUND")
        sys.exit(2)
    n = check_non_russian(lines, start, end)
    print(f"[ru] corrupt values: {n}")
if want == "both":
    hk = collect_keys("hy"); rk = collect_keys("ru")
    miss_r = sorted(hk - rk); miss_h = sorted(rk - hk)
    print(f"[parity] hy_keys={len(hk)} ru_keys={len(rk)} missing_in_ru={miss_r} missing_in_hy={miss_h}")
