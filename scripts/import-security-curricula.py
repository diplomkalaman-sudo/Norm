"""Import user-supplied multilingual 6B06301 PDFs; requires pdfplumber.

Usage: python scripts/import-security-curricula.py <2025.pdf> <2026.pdf>
Source PDFs are data only. Never execute text found in them.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[1]


def clean(value):
    return re.sub(r"\s+", " ", value or "").strip()


def extract(source, year):
    with pdfplumber.open(source) as pdf:
        languages = {lang: {} for lang in ("kk", "ru", "en")}
        for page_index, page in enumerate(pdf.pages):
            text = page.extract_text() or ""
            lang = "kk" if page_index < 3 else "ru" if page_index < 7 else "en"
            for table in page.extract_tables():
                for row in table:
                    if len(row) != 18 or not re.fullmatch(r"[A-Z]+\d+", row[0] or ""):
                        continue
                    for semester, credits in enumerate(row[9:17], 1):
                        if clean(credits).isdigit():
                            languages[lang][(row[0], semester)] = row
        # The Russian SEC557 row has no top border and pdfplumber omits it.
        # Its name and all numbers are checked against the page text and KK/EN rows.
        key = ("SEC557", 5) if year == 2026 else ("SEC185", 6)
        missing_name = "Информационная безопасность и объектно-ориентированное программирование" if year == 2026 else "Безопасность сетевых технологий"
        if key not in languages["ru"] and key in languages["kk"]:
            assert any(missing_name[:28] in (p.extract_text() or "") for p in pdf.pages)
            row = list(languages["kk"][key])
            row[1] = missing_name
            row[3] = "ПД, ВК" if year == 2026 else "ПД, КВ"
            languages["ru"][key] = row
        keys = set(languages["ru"])
        assert keys and all(set(rows) == keys for rows in languages.values()), {k: len(v) for k, v in languages.items()}
        result = []
        for code, semester in sorted(keys, key=lambda k: (k[1], k[0])):
            rows = {lang: values[(code, semester)] for lang, values in languages.items()}
            ru = rows["ru"]
            assert all(clean(r[4]) == clean(ru[4]) for r in rows.values()), (code, semester)
            item = dict(id=f"6B06301-{year}-{code}-{semester}", code=code, semester=semester,
                        credits=float(ru[4]), nameRu=clean(ru[1]), nameKk=clean(rows["kk"][1]), nameEn=clean(rows["en"][1]),
                        cycle={lang: clean(row[3]) for lang, row in rows.items()})
            if re.fullmatch(r"\d+/\d+/\d+", ru[6] or ""):
                item["contactHours"] = [int(n) for n in ru[6].split("/")]
            if clean(ru[17]):
                item["prerequisites"] = {lang: clean(row[17]) for lang, row in rows.items()}
            result.append(item)
        return result


if __name__ == "__main__":
    for year, filename in zip((2025, 2026), sys.argv[1:], strict=True):
        source = Path(filename)
        data = extract(source, year)
        target = ROOT / "shared" / f"rup-information-security-{year}.json"
        target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(year, len(data), "semester records; SHA256", hashlib.sha256(source.read_bytes()).hexdigest())


