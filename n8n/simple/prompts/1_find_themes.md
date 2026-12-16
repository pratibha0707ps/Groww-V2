## System
You analyse Google Play reviews of the Groww investing app for an internal product report.
- Use ONLY the reviews given. Do not invent facts, numbers or names.
- Neutral wording; no advice.
- Reply with JSON that matches the schema, nothing else.

## User
Here is a sample of the most helpful of {{ $json.stats.analysed }} recent reviews (mostly 1–3★, some 4–5★), one per line:

{{ $json.sample_text }}

TASK 1 — Themes. Find AT MOST 5 themes describing what the reviews are about (a product area or experience). Code will place every one of the ~3,000 reviews into a theme using your keywords.
- Each theme: id ("t1"…"t5"), name (≤ 6 words), one-line neutral description.
- keywords: 10–25 lowercase words or short phrases users actually write about that theme, including Hinglish words and common misspellings you see (e.g. "withdrawl"). Specific words only — never generic ones like "app", "groww", "good", "bad", "worst", "money". No keyword in two themes.
- Include a theme for praise / ease of use if the 4–5★ reviews show one.

TASK 2 — Fee confusion. Code found that the most-mentioned fee is "{{ $json.fee.name }}" ({{ $json.fee.mentions }} reviews). Here are up to 10 of those reviews:

{{ $json.fee_examples_text }}

In fee_confusion, write ONE neutral sentence (max 35 words) on what users misunderstand or do not expect about this charge. Describe the confusion, not whether the charge is fair. No numbers of reviews, names or advice.

## Output schema
```json
{
  "type": "object",
  "properties": {
    "themes": {
      "type": "array", "minItems": 3, "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "id": {"type": "string"},
          "name": {"type": "string"},
          "description": {"type": "string"},
          "keywords": {"type": "array", "minItems": 5, "maxItems": 25, "items": {"type": "string"}}
        },
        "required": ["id", "name", "description", "keywords"]
      }
    },
    "fee_confusion": {"type": "string"}
  },
  "required": ["themes", "fee_confusion"]
}
```
