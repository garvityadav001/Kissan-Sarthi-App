from flask import Flask, request, jsonify, render_template
import os
import requests
from ai_edge_litert.interpreter import Interpreter
from threading import Lock
from datetime import date
import numpy as np
from PIL import Image
import io
from dotenv import load_dotenv
from google import genai
from utils.disease_info import disease_remedies, disease_fertilizers

# Load environment variables
load_dotenv()

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
gemini_client = None
if GEMINI_API_KEY:
    try:
        gemini_client = genai.Client(api_key=GEMINI_API_KEY)
    except Exception as e:
        print(f"Error configuring Gemini: {type(e).__name__}")
else:
    print("Gemini is not configured: GEMINI_API_KEY is missing.")


def generate_gemini_content(contents):
    if gemini_client is None:
        raise RuntimeError("Gemini is not configured. Set GEMINI_API_KEY in .env.")

    response = gemini_client.models.generate_content(
        model=GEMINI_MODEL,
        contents=contents
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty response.")
    return response.text

RAPIDAPI_KEY = os.environ.get("RAPIDAPI_KEY", "")
RAPIDAPI_HOST = os.environ.get("RAPIDAPI_HOST", "weatherapi-com.p.rapidapi.com")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

def language_name(code):
    return {
        "en": "English",
        "hi": "Hindi",
        "pa": "Punjabi"
    }.get(code, "English")

def simple_farmer_instruction(language):
    lang_label = language_name(language)
    return (
        f"Write the answer in clear, simple, farmer-friendly {lang_label}. "
        "Use short sentences, practical farming words, and no heavy technical jargon. "
        "Focus on what the farmer should do today, what to avoid, and easy, useful advice they can understand quickly."
    )

# Constants
CLASS_NAMES = [
    'Apple___Apple_scab', 'Apple___Black_rot', 'Apple___Cedar_apple_rust', 'Apple___healthy',
    'Blueberry___healthy', 'Cherry_(including_sour)___Powdery_mildew', 
    'Cherry_(including_sour)___healthy', 'Corn_(maize)___Cercospora_leaf_spot Gray_leaf_spot', 
    'Corn_(maize)___Common_rust_', 'Corn_(maize)___Northern_Leaf_Blight', 'Corn_(maize)___healthy', 
    'Grape___Black_rot', 'Grape___Esca_(Black_Measles)', 'Grape___Leaf_blight_(Isariopsis_Leaf_Spot)', 
    'Grape___healthy', 'Orange___Haunglongbing_(Citrus_greening)', 'Peach___Bacterial_spot',
    'Peach___healthy', 'Pepper,_bell___Bacterial_spot', 'Pepper,_bell___healthy', 
    'Potato___Early_blight', 'Potato___Late_blight', 'Potato___healthy', 
    'Raspberry___healthy', 'Soybean___healthy', 'Squash___Powdery_mildew', 
    'Strawberry___Leaf_scorch', 'Strawberry___healthy', 'Tomato___Bacterial_spot', 
    'Tomato___Early_blight', 'Tomato___Late_blight', 'Tomato___Leaf_Mold', 
    'Tomato___Septoria_leaf_spot', 'Tomato___Spider_mites Two-spotted_spider_mite', 
    'Tomato___Target_Spot', 'Tomato___Tomato_Yellow_Leaf_Curl_Virus', 'Tomato___Tomato_mosaic_virus',
    'Tomato___healthy'
]

# Fail startup if the packaged model is missing or incompatible.
model = Interpreter(model_path=os.path.join(os.path.dirname(__file__), "plant.tflite"), num_threads=1)
model.allocate_tensors()
input_index = model.get_input_details()[0]["index"]
output_index = model.get_output_details()[0]["index"]
model_lock = Lock()


def read_photo(raw):
    with Image.open(io.BytesIO(raw)) as photo:
        if photo.width * photo.height > 20_000_000:
            raise ValueError("Image too large")
        return photo.convert("RGB")


@app.route('/')
def home():
    return render_template('index.html')
@app.route('/ping')
def ping():
    return 'pong'

@app.route('/api/predict', methods=['POST'])
def predict():

    if 'image' not in request.files:
        return jsonify({"error": "No image provided"}), 400
        
    file = request.files['image']
    language = request.form.get('language', 'en')
    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400

    try:
        # Read the image
        img_bytes = file.read()
        img = read_photo(img_bytes)
        
        # Preprocess the image
        img = img.resize((128, 128))
        input_arr = np.asarray(img, dtype=np.float32)[None, ...]
        with model_lock:
            model.set_tensor(input_index, input_arr)
            model.invoke()
            predictions = model.get_tensor(output_index)
        result_index = np.argmax(predictions)
        predicted_class = CLASS_NAMES[result_index]
        
        # Get remedies and fertilizers
        remedies = disease_remedies.get(predicted_class, ["No specific remedies found."])
        fertilizers = disease_fertilizers.get(predicted_class, ["No specific fertilizers found."])
        
        # Format the name nicely
        formatted_name = predicted_class.replace('___', ' - ').replace('_', ' ')
        is_healthy = "healthy" in predicted_class.lower()
        
        translated_prediction = None
        if language != 'en' and gemini_client:
            try:
                trans_prompt = f"Translate the following plant disease name, remedies list, and fertilizers list into simple, farmer-friendly language code '{language}'. Use easy words a farmer understands and keep the response practical. Return ONLY a valid JSON object with keys: 'predicted_class', 'remedies' (list of strings), 'fertilizers' (list of strings).\n\nName: {formatted_name}\nRemedies: {remedies}\nFertilizers: {fertilizers}"
                trans_text = generate_gemini_content(trans_prompt).strip()
                if trans_text.startswith('```json'): trans_text = trans_text[7:-3]
                if trans_text.endswith('```'): trans_text = trans_text[:-3]
                import json
                trans_dict = json.loads(trans_text.strip())
                
                translated_prediction = trans_dict.get('predicted_class', formatted_name)
                remedies = trans_dict.get('remedies', remedies)
                fertilizers = trans_dict.get('fertilizers', fertilizers)
            except Exception as e:
                print("Translation fallback failed:", type(e).__name__)
        
        # Confidence score
        confidence = float(predictions[0][result_index]) * 100
        
        return jsonify({
            "success": True,
            "prediction": formatted_name,
            "translated_prediction": translated_prediction,
            "is_healthy": is_healthy,
            "remedies": remedies,
            "fertilizers": fertilizers,
            "confidence": round(confidence, 2),
            "severity": None
        })
        
    except (OSError, ValueError, Image.DecompressionBombError):
        return jsonify({"error": "Invalid image or image exceeds 20 megapixels."}), 400
    except Exception as e:
        print(f"Error during prediction: {type(e).__name__}")
        return jsonify({"error": "Request failed. Please try again later."}), 500

@app.route('/api/chat', methods=['POST'])
def chat():
    if not gemini_client:
        return jsonify({"error": "AI model not configured. Please check your GEMINI_API_KEY in .env"}), 500
        
    # Handle both JSON and form data (for image uploads)
    if request.is_json:
        user_message = request.json.get('message', '')
        language = request.json.get('language', 'en')
        img_file = None
    else:
        user_message = request.form.get('message', '')
        language = request.form.get('language', 'en')
        img_file = request.files.get('image')

    if not user_message and not img_file:
        return jsonify({"error": "No message or image provided"}), 400
    
    try:
        # Provide context to the AI
        prompt = f"""You are Kissan Sarthi AI, an expert agricultural advisor and farming assistant.
        Your goal is to help farmers with crop management, disease prevention, and general farming practices.
        Keep your answers concise, practical, highly relevant to farming, and easy for farmers to understand.
        {simple_farmer_instruction(language)}
        
        CRITICAL: You MUST answer entirely in the language corresponding to language code '{language}'.
        
        User's question: {user_message}"""
        
        content_to_send = [prompt]
        
        if img_file and img_file.filename != '':
            img_bytes = img_file.read()
            img = read_photo(img_bytes)
            content_to_send.append(img)
        
        reply = generate_gemini_content(content_to_send)
        return jsonify({"success": True, "reply": reply})
    except Exception as e:
        print(f"Chat error: {type(e).__name__}")
        return jsonify({"error": "Request failed. Please try again later."}), 500

@app.route('/api/weather', methods=['POST'])
def weather_advisory():
    if not RAPIDAPI_KEY:
        return jsonify({"error": "Weather API key not configured. Please check your RAPIDAPI_KEY in .env"}), 500
        
    data = request.json
    if not data or 'location' not in data:
        return jsonify({"error": "No location provided"}), 400
        
    location = data['location']
    language = data.get('language', 'en')
    
    try:
        # 1. Fetch weather from RapidAPI (Requesting up to 15 days)
        weather_url = f"https://{RAPIDAPI_HOST}/forecast.json"
        headers = {
            "X-RapidAPI-Key": RAPIDAPI_KEY,
            "X-RapidAPI-Host": RAPIDAPI_HOST
        }
        weather_res = requests.get(
            weather_url,
            params={"q": location, "days": 15},
            headers=headers,
            timeout=15
        )
        weather_data = weather_res.json()
        
        if weather_res.status_code != 200:
            return jsonify({"error": weather_data.get("error", {}).get("message", "Failed to fetch weather")}), 400
            
        current = weather_data.get('current', {})
        temp = current.get('temp_c', 'N/A')
        humidity = current.get('humidity', 'N/A')
        description = current.get('condition', {}).get('text', 'N/A')
        
        # Parse Forecast Data
        forecast_days = weather_data.get('forecast', {}).get('forecastday', [])
        parsed_forecast = []
        forecast_summary = []
        
        for day in forecast_days:
            date = day.get('date')
            day_data = day.get('day', {})
            max_t = day_data.get('maxtemp_c')
            min_t = day_data.get('mintemp_c')
            cond = day_data.get('condition', {}).get('text')
            icon = day_data.get('condition', {}).get('icon')
            
            parsed_forecast.append({
                "date": date,
                "max_temp": max_t,
                "min_temp": min_t,
                "condition": cond,
                "icon": icon
            })
            forecast_summary.append(f"{date}: {cond}, {min_t}-{max_t}°C")
            
        forecast_text = "\n".join(forecast_summary)
        
        # 2. Get AI Advisory based on weather
        prompt = f"""You are an expert agricultural advisor. 
        The current weather in {location} is {temp}°C with {humidity}% humidity and {description}.
        
        Here is the forecast for the upcoming days:
        {forecast_text}
        
        Based on this weather outlook, please provide a concise agricultural advisory (under 200 words) structured exactly with these three headings:
        {simple_farmer_instruction(language)}
        
        ### 1. Recommended Actions

        (Provide 2-3 immediate, actionable steps farmers should take right now based on the current weather and upcoming forecast.)
        
        ### 2. Precautions for Current Crops
        (Identify any risks such as frost, heat stress, drought, or fungal/pest outbreaks due to the forecasted humidity and temperature. Detail what precautions to take for already sown crops.)
        
        ### 3. Sowing Recommendations
        (Suggest specific crops, vegetables, or plants that are ideal to sow or prepare for during this weather window in this region. If the weather is highly unfavorable for sowing, explicitly advise them to wait and explain why.)
        
        CRITICAL: Write the complete advisory, including every heading, in simple {language_name(language)}. Do not leave headings in English when another language is selected.
        """
        
        fallback_advisories = {
            "en": "The live forecast is available, but the AI farming advisory is temporarily unavailable. Please use the forecast as weather information only and consult a local agriculture expert for crop-specific decisions.",
            "hi": "ताज़ा मौसम पूर्वानुमान उपलब्ध है, लेकिन AI खेती सलाह अभी उपलब्ध नहीं है। पूर्वानुमान को केवल मौसम की जानकारी मानें और फसल संबंधी निर्णय के लिए स्थानीय कृषि विशेषज्ञ से सलाह लें।",
            "pa": "ਮੌਜੂਦਾ ਮੌਸਮ ਦੀ ਭਵਿੱਖਬਾਣੀ ਉਪਲਬਧ ਹੈ, ਪਰ AI ਖੇਤੀ ਸਲਾਹ ਇਸ ਵੇਲੇ ਉਪਲਬਧ ਨਹੀਂ। ਭਵਿੱਖਬਾਣੀ ਨੂੰ ਸਿਰਫ਼ ਮੌਸਮ ਦੀ ਜਾਣਕਾਰੀ ਵਜੋਂ ਵਰਤੋ ਅਤੇ ਫ਼ਸਲ ਬਾਰੇ ਫ਼ੈਸਲੇ ਲਈ ਸਥਾਨਕ ਖੇਤੀ ਮਾਹਿਰ ਨਾਲ ਸਲਾਹ ਕਰੋ।"
        }
        advisory_available = False
        advisory_text = fallback_advisories.get(language, fallback_advisories["en"])
        if gemini_client:
            try:
                advisory_text = generate_gemini_content(prompt)
                advisory_available = True
            except Exception as advisory_error:
                print(f"Weather AI advisory unavailable: {type(advisory_error).__name__}")
        
        return jsonify({
            "success": True, 
            "weather": {
                "temp": temp,
                "humidity": humidity,
                "description": description.capitalize() if isinstance(description, str) else description
            },
            "forecast": parsed_forecast,
            "advisory": advisory_text,
            "advisory_available": advisory_available
        })
    except Exception as e:
        print(f"Weather advisory error: {type(e).__name__}")
        return jsonify({"error": "Request failed. Please try again later."}), 500

@app.route('/api/guidebook', methods=['POST'])
def guidebook():
    if not gemini_client:
        return jsonify({"error": "AI model not configured. Please check your GEMINI_API_KEY in .env"}), 500
        
    data = request.json
    if not data or 'crop' not in data or 'soil' not in data:
        return jsonify({"error": "Crop and Soil Type are required"}), 400
        
    crop = data['crop']
    soil = data['soil']
    language = data.get('language', 'en')
    
    try:
        prompt = f"""You are a master agronomist. The user wants to grow '{crop}' in '{soil}' soil. 
        Generate a "Crop Farming Guidebook" that is approximately 3 to 4 pages long.
        Use Markdown formatting (Headers like #, ##, tables, bold text, bullet points).
        Keep your descriptions concise, clear, simple, and farmer-friendly. Avoid heavy technical words. Use practical local-language terms a farmer can understand easily.
        {simple_farmer_instruction(language)}
        
        CRITICAL: Write the entire guidebook in simple {language_name(language)}, including all headings, table headers, crop terms, and explanations. Do not leave English headings when another language is selected.
        
        Must include the following sections:
        # {crop.title()} Cultivation Guide
        
        ## 1. Soil Preparation & Sowing
        (Briefly explain soil treatment, plowing, depth, and spacing).
        
        ## 2. Recommended Fertilizers & Nutrition
        (List exact organic and chemical fertilizer names, NPK ratios, and a timeline of when to apply them).
        
        ## 3. Growth Schedule
        (Create a Markdown Table showing a timeline from Day 1 to Harvest).
        
        ## 4. Pest & Disease Management
        (Detail 2-3 common diseases/pests and their remedies).
        
        ## 5. Harvesting & Storage
        (Steps to harvest and post-harvest storage).
        
        ## 6. Executive Summary
        (A final 1-page summary stating the key points, total estimated duration from sowing to harvest, and the absolute best methods for success).
        """
        
        guide_response = generate_gemini_content(prompt)
        
        return jsonify({
            "success": True, 
            "guide": guide_response
        })
    except Exception as e:
        print(f"Guidebook error: {type(e).__name__}")
        return jsonify({"error": "Request failed. Please try again later."}), 500

@app.route('/api/economics', methods=['POST'])
def economics():
    if not gemini_client:
        return jsonify({"error": "AI model not configured. Please check your GEMINI_API_KEY in .env"}), 500
        
    data = request.json
    if not data or 'crop' not in data or 'land_size' not in data or 'unit' not in data:
        return jsonify({"error": "Crop, Land Size, and Unit are required"}), 400
        
    crop = data['crop']
    land_size = data['land_size']
    unit = data['unit']
    language = data.get('language', 'en')
    
    try:
        prompt = f"""You are an expert Indian agricultural economist. The farmer is planning to grow '{crop}' on exactly '{land_size} {unit}' of land in India.
        Generate a CONCISE, SINGLE-PAGE financial calculation report. 
        CRITICAL: All calculations MUST be in Indian Rupees (INR / ₹) and based on current estimated Indian market prices.
        Use Markdown formatting (Headers like #, ##, Markdown Tables). Keep descriptions extremely brief and very simple for farmers so the entire output fits on one printed page.
        {simple_farmer_instruction(language)}
        
        Must include the following exact sections:
        # Financial Projection: {crop.title()} ({land_size} {unit})
        
        ## 1. Market Price (India)
        (State the estimated current selling price per Quintal, Ton, or Kg in ₹).
        
        ## 2. Estimated Costs Breakdown (₹)
        (Create a single concise Markdown Table. Columns: 'Expense Category', 'Estimated Cost (₹)').
        Categories: Seeds, Fertilizers/Pesticides, Labor, Water/Irrigation, Miscellaneous, Total Cost.
        
        ## 3. Revenue & Profit Projection (₹)
        (Create a single concise Markdown Table.
        Rows: 'Estimated Total Yield', 'Expected Gross Revenue (₹)', 'Total Estimated Costs (₹)', 'Projected Net Profit (₹)').
        
        CRITICAL: Write the entire report (including all headings, content, and table labels) in simple {language_name(language)}, but keep the currency symbol as ₹.
        """
        
        report_response = generate_gemini_content(prompt)
        
        return jsonify({
            "success": True, 
            "report": report_response
        })
    except Exception as e:
        print(f"Economics error: {type(e).__name__}")
        return jsonify({"error": "Request failed. Please try again later."}), 500


# ==================== WATER FOOTPRINT CALCULATOR ====================
@app.route('/api/water-footprint', methods=['POST'])
def water_footprint():
    if not gemini_client:
        return jsonify({"error": "AI model not configured."}), 500
    
    data = request.json
    crop_type = data.get('cropType', '')
    region = data.get('region', '')
    soil_type = data.get('soilType', '')
    irrigation_method = data.get('irrigationMethod', '')
    rainfall = data.get('rainfall', 0)
    temperature = data.get('temperature', 25)
    humidity = data.get('humidity', 50)
    area = data.get('area', 1000)
    
    if not crop_type or not area:
        return jsonify({"error": "Crop type and area are required"}), 400
    
    try:
        # Water usage base rates per crop (liters per sq meter per day)
        crop_water_rates = {
            'Wheat': 5.5, 'Rice': 12.0, 'Maize': 6.0,
            'Sugarcane': 15.0, 'Cotton': 7.5
        }
        base_rate = crop_water_rates.get(crop_type, 7.0)
        
        # Adjust for irrigation efficiency
        irrigation_factor = {'Drip': 0.7, 'Sprinkler': 0.85, 'Flood': 1.0}.get(irrigation_method, 1.0)
        # Adjust for soil type
        soil_factor = {'Sandy': 1.2, 'Loamy': 1.0, 'Clayey': 0.9}.get(soil_type, 1.0)
        # Adjust for temperature
        temp_factor = max(0.8, min(1.4, 1.0 + (temperature - 25) * 0.02))
        # Reduce for rainfall (convert mm/year to liters/sqm/day)
        rainfall_daily = rainfall / 365
        
        daily_water = max(0, (base_rate * irrigation_factor * soil_factor * temp_factor) - (rainfall_daily * 0.6))
        total_days = 120  # avg growing season
        total_water = daily_water * area * total_days / 1000  # in cubic meters
        weekly_water = daily_water * area * 7 / 1000
        
        prompt = f"""You are an agricultural water expert. A farmer wants to grow {crop_type} on {area} sq meters 
        in {region or 'India'} with {soil_type or 'unknown'} soil using {irrigation_method or 'standard'} irrigation.
        Annual rainfall: {rainfall}mm, Temperature: {temperature}°C, Humidity: {humidity}%.
        
        Provide a brief, practical water management advisory in 3-4 bullet points.
        Focus on: water conservation tips specific to their crop/region, best irrigation timing, and water-saving techniques.
        Keep it concise and farmer-friendly."""
        
        advisory = "AI advisory is temporarily unavailable. Please retry later or consult a local agriculture expert."
        advisory_available = False
        try:
            advisory = generate_gemini_content(prompt)
            advisory_available = True
        except Exception as advisory_error:
            print(f"Water footprint AI advisory unavailable: {type(advisory_error).__name__}")

        return jsonify({
            "success": True,
            "totalWater": round(total_water, 2),
            "dailyWater": round(daily_water * area / 1000, 4),
            "weeklyWater": round(weekly_water, 4),
            "advisory": advisory,
            "advisory_available": advisory_available
        })
    except Exception as e:
        return jsonify({"error": "Request failed. Please try again later."}), 500


# ==================== MARKET ANALYSIS ====================
@app.route('/api/market-analysis', methods=['POST'])
def market_analysis():
    if not gemini_client:
        return jsonify({"error": "AI model not configured."}), 500
    
    data = request.json
    crop = data.get('crop', '')
    state = data.get('state', 'India')
    language = data.get('language', 'en')
    
    if not crop:
        return jsonify({"error": "Crop name is required"}), 400
    
    try:
        lang_label = language_name(language)
        prompt = f"""You are an expert Indian agricultural market analyst. Provide a detailed market analysis for {crop} in {state}, India.

        Include the following in your response (use Markdown formatting):
        ## Current Market Price
        (Give estimated current Mandi price range in ₹ per quintal)
        
        ## Price Trend (Last 3 Months)
        (Describe price movement — rising, falling, stable — and key reasons)
        
        ## Best Selling Locations
        (Name 3-4 major mandis or cities where this crop fetches best prices)
        
        ## Market Demand Forecast
        (Next 30-60 day demand outlook)
        
        ## Farmer Tips
        (2-3 practical tips for maximizing profit when selling)
        
        {simple_farmer_instruction(language)}
        CRITICAL: Write entirely in {lang_label}."""
        
        analysis = generate_gemini_content(prompt)
        
        return jsonify({"success": True, "analysis": analysis})
    except Exception as e:
        return jsonify({"error": "Request failed. Please try again later."}), 500


# ==================== GOVERNMENT SCHEMES ====================
@app.route('/api/govt-schemes', methods=['POST'])
def govt_schemes():
    if not gemini_client:
        return jsonify({"error": "AI model not configured."}), 500
    
    data = request.json
    query = data.get('query', '')
    state = data.get('state', '')
    language = data.get('language', 'en')
    
    if not query:
        return jsonify({"error": "Query is required"}), 400
    
    try:
        lang_label = language_name(language)
        prompt = f"""You are an expert on Indian government agricultural schemes and policies.
        
        A farmer is asking: "{query}"
        State: {state or 'India (any state)'}
        
        Provide helpful, accurate information about relevant government schemes. Include:
        
        ## Relevant Schemes
        (List 2-4 most relevant central/state government schemes with their official names)
        
        ## Key Benefits
        (What financial aid, subsidies, or support each scheme provides)
        
        ## Eligibility
        (Who can apply — land size, income, crop type requirements)
        
        ## How to Apply
        (Application process — online portal, documents needed, where to go)
        
        ## Important Links/Contacts
        (Official websites or helpline numbers)
        
        {simple_farmer_instruction(language)}
        CRITICAL: Write the complete response in simple {lang_label}. Be accurate about real Indian government schemes."""
        
        response_text = generate_gemini_content(prompt)
        
        return jsonify({"success": True, "response": response_text})
    except Exception as e:
        return jsonify({"error": "Request failed. Please try again later."}), 500


# ==================== CROP WASTE EXCHANGE ====================
@app.route('/api/waste-exchange/list', methods=['GET'])
def get_waste_listings():
    """Return sample waste exchange listings"""
    import json
    listings_file = os.path.join(os.path.dirname(__file__), 'waste_listings.json')
    
    if os.path.exists(listings_file):
        with open(listings_file, 'r') as f:
            listings = json.load(f)
    else:
        listings = [
            {"id": 1, "type": "Paddy Straw", "quantity": "50 Quintals", "location": "Punjab", "contact": "Demo", "date": "2026-10-01", "use": "Composting"},
            {"id": 2, "type": "Wheat Straw", "quantity": "30 Quintals", "location": "Haryana", "contact": "Demo", "date": "2026-10-02", "use": "Animal Feed"},
            {"id": 3, "type": "Sugarcane Bagasse", "quantity": "100 Quintals", "location": "UP", "contact": "Demo", "date": "2026-10-03", "use": "Biofuel"},
        ]
    return jsonify({"success": True, "listings": listings})

@app.route('/api/waste-exchange/post', methods=['POST'])
def post_waste_listing():
    """Post a new waste exchange listing"""
    import json
    data = request.json
    waste_type = data.get('wasteType', '')
    quantity = data.get('quantity', '')
    location = data.get('location', '')
    contact = data.get('contact', '')
    use_for = data.get('useFor', '')
    
    if any(not isinstance(v, str) or len(v) > 200 for v in
           (waste_type, quantity, location, contact, use_for)):
        return jsonify({"error": "Invalid listing fields"}), 400
    if not waste_type or not quantity or not location:
        return jsonify({"error": "Waste type, quantity, and location are required"}), 400
    
    listings_file = os.path.join(os.path.dirname(__file__), 'waste_listings.json')
    if os.path.exists(listings_file):
        with open(listings_file, 'r') as f:
            listings = json.load(f)
    else:
        listings = []
    
    new_listing = {
        "id": len(listings) + 1,
        "type": waste_type,
        "quantity": quantity,
        "location": location,
        "contact": contact,
        "use": use_for,
        "date": date.today().isoformat()
    }
    listings.append(new_listing)
    
    with open(listings_file, 'w') as f:
        json.dump(listings, f)
    
    return jsonify({"success": True, "message": "Listing posted successfully!", "listing": new_listing})


# ==================== SOIL HEALTH ====================
@app.route('/api/soil-health', methods=['POST'])
def soil_health():
    if not gemini_client:
        return jsonify({"error": "AI model not configured."}), 500
    
    data = request.json
    soil_type = data.get('soilType', '')
    ph_level = data.get('phLevel', '')
    nitrogen = data.get('nitrogen', '')
    phosphorus = data.get('phosphorus', '')
    potassium = data.get('potassium', '')
    organic_matter = data.get('organicMatter', '')
    location = data.get('location', 'India')
    language = data.get('language', 'en')
    
    if not soil_type:
        return jsonify({"error": "Soil type is required"}), 400
    
    try:
        lang_label = language_name(language)
        prompt = f"""You are an expert soil scientist and agricultural advisor in India.
        
        A farmer has shared their soil test results:
        - Soil Type: {soil_type}
        - pH Level: {ph_level or 'Not tested'}
        - Nitrogen (N): {nitrogen or 'Not tested'} kg/ha
        - Phosphorus (P): {phosphorus or 'Not tested'} kg/ha
        - Potassium (K): {potassium or 'Not tested'} kg/ha
        - Organic Matter: {organic_matter or 'Not tested'}%
        - Location: {location}
        
        Provide a comprehensive soil health report using Markdown:
        
        ## Soil Health Score
        (Give an overall score out of 10 based on available data, with brief explanation)
        
        ## Current Soil Condition Analysis
        (Analyze each parameter provided — what it means for crop growth)
        
        ## Key Deficiencies & Issues
        (Identify what's missing or problematic)
        
        ## Recommended Fertilizers & Amendments
        (Specific fertilizer names, quantities per acre, and application timing)
        
        ## Best Crops for This Soil
        (List 5 crops most suitable for these soil conditions)
        
        ## Soil Improvement Plan
        (Step-by-step 3-6 month plan to improve soil health)
        
        {simple_farmer_instruction(language)}
        CRITICAL: Write the complete report in {lang_label}."""
        
        report = generate_gemini_content(prompt)
        
        return jsonify({"success": True, "report": report})
    except Exception as e:
        return jsonify({"error": "Request failed. Please try again later."}), 500


if __name__ == '__main__':
    # Running on 0.0.0.0 allows other devices on the local network to access the app
    app.run(host='0.0.0.0', debug=False, port=int(os.getenv("PORT", "8080")))
