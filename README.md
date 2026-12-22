# One Sentence

Type what you need in one sentence and get a small working app. Everything runs on your own computer, with your own AI model.

What makes it different from asking a chatbot for code: it tries the app out before you get it.

1. The model plans the app and writes down what a user would expect of it, as checks.
2. It writes the app.
3. A hidden browser opens the app at phone size, types, clicks, closes and reopens it, and runs every check.
4. Whatever went wrong goes back to the model, up to five times.
5. The model looks at a picture of the screen and tidies up. If that breaks something, the working version stays.

You always see which checks passed and which didn't. Ask for a change in plain words and the old checks run again too.

## Start

Needs Node 22 or newer, Chrome, Edge or Chromium, and a model on an OpenAI-compatible address (llama.cpp, LM Studio, Ollama).

```
node server.mjs
```

Open http://localhost:8790. Another model address: `LLM=http://127.0.0.1:11434`, another model: `MODEL=name`.

## Good to know

- The model writes both the app and its checks, so a check can be wrong or miss something. When a check keeps failing, the model may correct it once, and the screen tells you so.
- "All checks passed" means those checks passed. Look for yourself before you rely on an app, above all with money.
- Made apps are locked in: no internet, no files, no other apps. What you enter in them stays in `apps/` on this computer.
- Only this computer can open the program. `LISTEN=127.0.0.1,<address>` adds an address. There is no password, so anyone who can reach that address can use it.
- Suited to lists, calculators, trackers, timers and forms. Not to anything that needs live data, accounts or several users.

## Tests

`node test.mjs` (hidden browser) and `node server.test.mjs` (the program). Neither needs a model.
