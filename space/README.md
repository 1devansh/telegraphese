---
title: Telegraphese Compressor
emoji: 📠
colorFrom: yellow
colorTo: blue
sdk: docker
app_port: 7860
license: mit
short_description: Keep/drop prompt compressor that deletes filler words
---

# Telegraphese Compressor

Serves the `1DevanshBuilds/telegraphese-keepdrop` token-classification model over HTTP.
The model gives every word a keep probability. The service keeps the most likely words in
their original order and deletes the rest. It never rewrites or adds words.

These words are always kept: numbers and units, negations, modal and rule words (must,
only, unless and so on), backtick code, quoted strings, URLs, paths, emails,
`{{placeholders}}`, `${vars}`, ALL-CAPS words, capitalised words that do not start a
sentence, and list or heading markers. Fenced code blocks are copied verbatim. Line breaks
and indentation are preserved.

Set `MODEL_ID` to serve a different checkpoint.

## API

`GET /` and `GET /health`

```json
{"ok": true, "model": "1DevanshBuilds/telegraphese-keepdrop"}
```

`POST /compress`

```json
{"segments": [{"id": 1, "text": "Please make sure that you always run the tests."}], "rate": 0.6}
```

- `rate` is the share of words to keep, from 0.3 to 0.95 (default 0.6). Forced words can
  push the kept share above it.
- At most 200 segments and 20,000 characters in total. Larger requests get a 413.
- Errors come back as `{"error": "..."}`.

Response:

```json
{
  "model": "1DevanshBuilds/telegraphese-keepdrop",
  "rate": 0.6,
  "segments": [{"id": 1, "compressed": "make sure always run tests.", "kept": 5, "total": 9}]
}
```

`kept` and `total` are word counts. Words in fenced code blocks count as kept.
