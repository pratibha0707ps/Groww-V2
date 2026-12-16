# Prompt: pick_quotes

**n8n node:** Basic LLM Chain "Pick quotes" · Groq Chat Model (temperature 0) · Structured Output Parser

## System
You pick short, representative user quotes for an internal product report.
{{ shared rules from _rules.md }}

## User
For each of the 3 themes below, pick **one** review that best represents the theme and copy an **exact excerpt** from it:
- the excerpt must be copied **word-for-word** from the review (no fixing spelling, no paraphrasing, no joining two sentences);
- 8–20 words (the whole pulse must stay under 250 words);
- specific (describes what happened), not abusive, no personal details;
- a different review for each theme.

{{ $json.candidates_text }}

## Output schema
```json
{
  "type": "object",
  "properties": {
    "quotes": {
      "type": "array", "minItems": 3, "maxItems": 3,
      "items": {
        "type": "object",
        "properties": {
          "theme": {"type": "string"},
          "review_id": {"type": "string"},
          "excerpt": {"type": "string"}
        },
        "required": ["theme", "review_id", "excerpt"]
      }
    }
  },
  "required": ["quotes"]
}
```

Code then checks every excerpt against the review text (`n8n/code/verify_quotes.js`); an excerpt that isn't found word-for-word is replaced.
