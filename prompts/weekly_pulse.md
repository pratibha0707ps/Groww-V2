# Prompt: weekly_pulse

**n8n node:** Basic LLM Chain "Write pulse" · Groq Chat Model (temperature 0.2) · Structured Output Parser
**Input item:** "Pulse facts" (`$json.facts_text`, `$json.retry_text`)

The LLM writes **only short sentences**. Code ("Check outputs") builds the final Markdown around them: the headings, every number, and the 3 verified quotes are inserted by code, so they can't be changed or invented.

## System
You write a weekly internal pulse for Groww's product, support and leadership teams, based on Play Store reviews.
{{ shared rules from _rules.md }}
Style: plain English, specific, no hype, no blame. You are writing for colleagues, not for customers.

## User
Here are this week's facts:

{{ $json.facts_text }}

Write:
1. **theme_summaries** — for each of the 3 themes, one sentence (max 18 words) on what users are actually reporting. Don't repeat the counts.
2. **key_observation** — 1–2 sentences (max 40 words) linking the themes. Mention the fee confusion and its review count exactly as given.
3. **action_ideas** — exactly 3 concrete product or support actions (max 20 words each), each tied to a theme or to the fee confusion. Start each one with a verb. No vague ideas like "improve the app".

Keep the total under 150 words. Don't include names, review IDs or quotes.

{{ $json.retry_text }}

## Output schema
```json
{
  "type": "object",
  "properties": {
    "theme_summaries": {
      "type": "array", "minItems": 3, "maxItems": 3,
      "items": {
        "type": "object",
        "properties": { "theme_id": {"type": "string"}, "summary": {"type": "string"} },
        "required": ["theme_id", "summary"]
      }
    },
    "key_observation": {"type": "string"},
    "action_ideas": { "type": "array", "minItems": 3, "maxItems": 3, "items": {"type": "string"} }
  },
  "required": ["theme_summaries", "key_observation", "action_ideas"]
}
```

## Final layout (built by code)
```
# Groww Weekly Review Pulse — {date}
*{n} Play Store reviews · {period} · avg {x}★*

## Top themes
1. **{name}** — {count} reviews ({share}%), avg {r}★. {summary}
2. …
3. …

## What users are saying
> "{verified quote}" — {r}★, {theme}
> …
> …

## Key observation
{key_observation}

## 3 action ideas
1. {idea}
2. {idea}
3. {idea}
```
