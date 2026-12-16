# Prompt: describe_fee

**n8n node:** Basic LLM Chain "Describe fee confusion" · Groq Chat Model (temperature 0) · Structured Output Parser
**Input item:** "Pick fee issue" (`$json.fee_issue`, `$json.examples_text`)

Code has already found which fee users mention most and counted it. The LLM only puts the confusion into one plain sentence.

## System
You summarise customer confusion for an internal product report.
{{ shared rules from _rules.md }}

## User
Users of Groww most often complain about: **{{ $json.fee_issue.fee_name }}** ({{ $json.fee_issue.mentions }} reviews).
Here are up to 10 of those reviews:

{{ $json.examples_text }}

In ONE neutral sentence (max 35 words), say what users seem to misunderstand or not expect about this charge. Describe the confusion, not whether the charge is fair. No quotes, names, numbers of reviews or advice.

## Output schema
```json
{
  "type": "object",
  "properties": { "what_users_think": {"type": "string"} },
  "required": ["what_users_think"]
}
```
