# Kissan Sarthi

Flask farming assistant with a packaged plant image classifier, multilingual advice, weather forecasts and a demo crop waste exchange.

## Deploy on Render

1. Create a private GitHub repository. Upload the contents of this folder with app.py and render.yaml at the repository root. Include the dotfiles, especially .gitignore and .python-version. Never upload .env or your virtual environment.
2. In the Render dashboard, choose New → Blueprint and select the repository. Review the free web service and enter GEMINI_API_KEY and RAPIDAPI_KEY as secret values. Use a RapidAPI key subscribed to weatherapi-com.p.rapidapi.com. GEMINI_MODEL can override the original model name if needed.
3. Deploy and check /ping for pong, then test a photo, chat and weather. The image classifier works without external keys. Set provider quotas before sharing the public URL. Public visitors can consume API credits.

## Run locally

Use Python 3.12 on Linux or a supported Mac.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
# Add keys in .env if using online features
python app.py
```

Open http://localhost:8080. The deployed service uses Gunicorn with one worker. Keep one worker while using local JSON storage.

## Scope and limits

- plant.tflite contains FP16 weights converted from trained_plant_disease_model_fixed.keras. Keep the original training files separately. Prediction confidence does not measure disease severity. Confirm diagnoses before acting on advice.
- Upload limit is 10 MiB per request and 20 megapixels per photo. Chat images and prompts can be sent to Gemini. Weather queries send location to the weather provider.
- Listings and contact details are public and temporary. Use demo data only. Render free instances lose local changes on restart, redeploy or spin-down. Use a persistent database and add abuse controls before accepting real listings.
