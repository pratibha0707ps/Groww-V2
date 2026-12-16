# Prompt: discover_themes

**n8n node:** Basic LLM Chain "Discover themes" · Groq Chat Model (temperature 0) · Structured Output Parser (schema below)

## System
You analyse app-store reviews of **Groww** (an Indian investing app for stocks, mutual funds, IPOs and F&O) for an internal product team.
{{ shared rules from _rules.md }}

## User
Below are {{ $json.sample_size }} recent Groww Play Store reviews (a representative sample: mostly 1–3★, some 4–5★). Each line is `[review_id] (rating★) text`. Some reviews mix Hindi and English.

Find **at most 5** themes that describe **what the reviews are about** (the product area or experience). Code will then place **every** review (about 3,000) into a theme using the keywords you give, so the keywords matter as much as the names.

Rules for themes:
- At most 5. Fewer is fine if the reviews don't support 5.
- Distinct and non-overlapping (a review should clearly belong to one).
- About the product experience, not about sentiment alone ("Customer support & account issues", not "Angry users").
- Charges/fees complaints get their own theme if they appear more than a handful of times.
- Short names (≤ 6 words), one-line neutral descriptions.
- For each theme, give **10–25 keywords**: lowercase single words or short phrases that users actually write about this theme, including common Hinglish words and misspellings you see (e.g. "withdrawl", "paisa"). Prefer specific words ("withdrawal", "kyc", "brokerage", "freeze", "chart"); never use generic words that fit any review ("app", "groww", "good", "bad", "worst", "best", "money", "please").
- Keywords should not repeat across themes.

Reviews:
{{ $json.sample_text }}

## Output schema
```json
{
  "type": "object",
  "properties": {
    "themes": {
      "type": "array", "minItems": 1, "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "id": {"type": "string", "description": "t1, t2, ... t5"},
          "name": {"type": "string"},
          "description": {"type": "string"},
          "keywords": {"type": "array", "minItems": 5, "maxItems": 25, "items": {"type": "string"}}
        },
        "required": ["id", "name", "description", "keywords"]
      }
    }
  },
  "required": ["themes"]
}
```
