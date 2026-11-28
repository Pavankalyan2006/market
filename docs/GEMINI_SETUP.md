# Gemini setup

MarketMind's AI runs **only on the backend**. The Gemini key never goes into the Android app, the APK, Expo public env vars, logs or Git.

## 1. Get a key
1. Open **Google AI Studio → API keys**: https://aistudio.google.com/apikey (sign in with your Google account).
2. Create a key in a new or existing Google Cloud project.
3. Optional: link billing to move from the Free tier to Tier 1 (higher limits; Gemini 4 Carbon/Argon/Neon have **no free tier**).

## 2. Configure the server
```powershell
cd MarketMind\backend
notepad .env          # created from .env.example; already contains a generated MARKETMIND_DEVICE_TOKEN
```
Set `GEMINI_API_KEY=<your key>` and save. `.env` is git-ignored.

## 3. Run
```powershell
C:\m\pyenv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
adb reverse tcp:8000 tcp:8000
```
The server binds to 127.0.0.1 only. The phone reaches it through the USB `adb reverse` tunnel.

## 4. Verify
- `http://127.0.0.1:8000/v1/health` should show `"gemini_configured": true` and never shows the key.
- App → Settings → AI: "Gemini API key configured on server".
- `GET /v1/ai/health` (with the device token) checks every configured model against the live model list.

## If the key is missing
The API returns `503 gemini_not_configured`, and the app shows a setup card. It **never** fabricates an answer.
