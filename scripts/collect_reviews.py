"""Phase 1 — collect recent public Groww reviews from Google Play into a CSV.

Keeps only: date, rating, text, app_version, thumbs_up (+ our own review_id).
Drops reviewer names, profile images, Google review ids and developer replies.
Masks personal data inside the review text (emails, phone numbers, PAN-like codes,
long digit runs).

Usage:
    pip install -r scripts/requirements.txt
    python scripts/collect_reviews.py                 # last 12 weeks
    python scripts/collect_reviews.py --weeks 8
    python scripts/collect_reviews.py --remask        # re-apply masking to the saved CSV
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from google_play_scraper import Sort, reviews

APP_ID = "com.nextbillion.groww"
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
MAX_REVIEWS = 30_000
PAGE = 200

PII_PATTERNS = [
    (re.compile(r"\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b"), "[removed email]"),
    (re.compile(r"\b[A-Za-z]{5}\d{4}[A-Za-z]\b"), "[removed id]"),                      # PAN-like
    (re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)"), "[removed phone]"),
    (re.compile(r"(?<!\d)\d{9,18}(?!\d)"), "[removed number]"),                          # account / folio / Aadhaar-like
    (re.compile(r"(?<!\d)\d{4}\s\d{4}\s\d{4}(?!\d)"), "[removed number]"),               # spaced Aadhaar
    # a person's name written after "@" (e.g. "@ Firstname Lastname"); brand handles like @groww are kept
    (re.compile(r"@\s?(?!(?i:groww|grow)\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?"), "@[removed name]"),
    # self-introductions: "My name is Ravi Kumar", "myself Ravi"
    (re.compile(r"\b((?i:my name is|myself))\s+[A-Z][a-z]+(?:\s[A-Z][a-z]+)?"), r"\1 [removed name]"),
    # names after a title: "Mr Saroj Kumar Behar", "Mrs. Rao", "Shri ..." (name words may be lowercase)
    (re.compile(r"\b((?i:mr|mrs|ms|miss|shri|smt)\.?)\s+[A-Za-z][a-z]+(?:\s(?!(?i:who|is|was|from|and|the|of|has|had|said|sir)\b)[A-Za-z][a-z]+){0,2}"), r"\1 [removed name]"),
]


def mask_pii(text: str) -> str:
    for pattern, repl in PII_PATTERNS:
        text = pattern.sub(repl, text)
    return text


def clean_text(text: str | None) -> str:
    text = (text or "").replace("\r", " ").replace("\n", " ")
    return re.sub(r"\s+", " ", text).strip()


def fetch(weeks: int) -> list[dict]:
    cutoff = datetime.now(timezone.utc) - timedelta(weeks=weeks)
    rows: list[dict] = []
    token = None
    while len(rows) < MAX_REVIEWS:
        batch, token = reviews(APP_ID, lang="en", country="in", sort=Sort.NEWEST,
                               count=PAGE, continuation_token=token)
        if not batch:
            break
        oldest_in_batch = None
        for r in batch:
            at = r["at"].replace(tzinfo=timezone.utc)
            oldest_in_batch = at
            if at < cutoff:
                continue
            rows.append({
                "date": at.date().isoformat(),
                "rating": int(r["score"]),
                "text": mask_pii(clean_text(r.get("content"))),
                "app_version": r.get("reviewCreatedVersion") or "",
                "thumbs_up": int(r.get("thumbsUpCount") or 0),
            })
        if oldest_in_batch and oldest_in_batch < cutoff:
            break
        if token is None:
            break
        time.sleep(0.5)
    return rows


EXCLUDED_FILE = Path(__file__).with_name("excluded_reviews.txt")


def excluded_hashes() -> set[str]:
    """sha1 fingerprints of reviews removed on purpose (see scripts/excluded_reviews.txt)."""
    if not EXCLUDED_FILE.exists():
        return set()
    lines = EXCLUDED_FILE.read_text(encoding="utf-8").splitlines()
    return {ln.split()[0] for ln in lines if ln.strip() and not ln.startswith("#")}


def drop_excluded(df: "pd.DataFrame") -> "pd.DataFrame":
    bad = excluded_hashes()
    keep = ~df["text"].astype(str).str.strip().map(lambda t: hashlib.sha1(t.encode("utf-8")).hexdigest()).isin(bad)
    return df[keep].reset_index(drop=True)


def remask_existing() -> int:
    """Apply the current masking rules + exclusions to the saved CSVs without downloading again."""
    for name in ("groww_reviews.csv", "groww_reviews_sample.csv"):
        path = DATA / name
        df = pd.read_csv(path)
        df["text"] = df["text"].astype(str).map(mask_pii)
        before = len(df)
        df = drop_excluded(df)
        df.to_csv(path, index=False)
        print(f"{name}: re-masked, {before - len(df)} excluded review(s) removed")
    summary_path = DATA / "reviews_summary.json"
    if summary_path.exists():
        df = pd.read_csv(DATA / "groww_reviews.csv")
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        words = df["text"].astype(str).str.split().str.len()
        summary.update({
            "reviews": int(len(df)),
            "rating_mix": {str(k): int(v) for k, v in sorted(Counter(df["rating"]).items())},
            "reviews_with_4plus_words": int((words >= 4).sum()),
            "excluded_reviews": len(excluded_hashes()),
        })
        summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--remask", action="store_true", help="re-apply masking to the saved CSV only")
    args = ap.parse_args()
    if args.remask:
        return remask_existing()
    if not 8 <= args.weeks <= 12:
        raise SystemExit("--weeks must be between 8 and 12")

    rows = fetch(args.weeks)
    df = pd.DataFrame(rows).sort_values(["date", "thumbs_up"], ascending=[False, False]).reset_index(drop=True)
    df = df[df["text"].str.len() > 0].reset_index(drop=True)
    df = drop_excluded(df)
    df.insert(0, "review_id", [f"rv_{i:05d}" for i in range(1, len(df) + 1)])

    DATA.mkdir(exist_ok=True)
    df.to_csv(DATA / "groww_reviews.csv", index=False)
    df.sample(n=min(50, len(df)), random_state=7).sort_values("date", ascending=False) \
      .to_csv(DATA / "groww_reviews_sample.csv", index=False)

    words = df["text"].str.split().str.len()
    weekly = df.assign(week=pd.to_datetime(df["date"]).dt.to_period("W-SUN").astype(str)) \
               .groupby("week").size().to_dict()
    summary = {
        "app_id": APP_ID,
        "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "weeks_requested": args.weeks,
        "reviews": int(len(df)),
        "date_from": df["date"].min(),
        "date_to": df["date"].max(),
        "rating_mix": {str(k): int(v) for k, v in sorted(Counter(df["rating"]).items())},
        "reviews_with_4plus_words": int((words >= 4).sum()),
        "reviews_per_week": {k: int(v) for k, v in weekly.items()},
        "columns": list(df.columns),
    }
    (DATA / "reviews_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "reviews_per_week"}, indent=2))
    print(f"weeks covered: {len(weekly)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
