function escapeText(value) {
    const node = document.createElement('span');
    node.textContent = String(value ?? '');
    return node.innerHTML;
}

function safeMarkdown(text) {
    if (!window.marked || !window.DOMPurify) return escapeText(text);
    return DOMPurify.sanitize(marked.parse(text), { USE_PROFILES: { html: true } });
}

document.addEventListener('DOMContentLoaded', () => {
    // Global Language State
    const savedLanguage = localStorage.getItem('kissan-sarthi-language');
    window.globalLang = ['en', 'hi', 'pa'].includes(savedLanguage) ? savedLanguage : 'en';
    window.translate = (key) => translations[window.globalLang]?.[key] || translations.en[key] || key;
    const langSelect = document.getElementById('global-language');
    const homeLangSelect = document.getElementById('home-language');

    // Function to translate UI elements
    function updateTranslations(lang) {
        if (!translations || !translations[lang]) return;
        document.documentElement.lang = lang === 'pa' ? 'pa' : lang;
        
        const texts = document.querySelectorAll('[data-i18n]');
        texts.forEach(el => {
            const key = el.getAttribute('data-i18n');
            if (translations[lang][key]) {
                if (el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3' || el.tagName === 'P' || el.tagName === 'SPAN') {
                    el.innerText = translations[lang][key];
                } else {
                    el.innerText = translations[lang][key];
                }
            }
        });

        const placeholders = document.querySelectorAll('[data-i18n-placeholder]');
        placeholders.forEach(el => {
            const key = el.getAttribute('data-i18n-placeholder');
            if (translations[lang][key]) {
                el.placeholder = translations[lang][key];
            }
        });

        ['title', 'alt'].forEach(attribute => {
            document.querySelectorAll(`[data-i18n-${attribute}]`).forEach(el => {
                const key = el.getAttribute(`data-i18n-${attribute}`);
                if (translations[lang][key]) {
                    el.setAttribute(attribute, translations[lang][key]);
                }
            });
        });
        
        // Keep both selectors in sync
        if (langSelect) langSelect.value = lang;
        if (homeLangSelect) homeLangSelect.value = lang;
    }

    function changeLanguageHandler(e) {
        window.globalLang = e.target.value;
        localStorage.setItem('kissan-sarthi-language', window.globalLang);
        updateTranslations(window.globalLang);

        const voiceMap = {
            en: 'en-US',
            hi: 'hi-IN',
            pa: 'pa-IN'
        };

        if (recognition) {
            recognition.lang = voiceMap[window.globalLang] || 'en-US';
        }

        if (weatherRecognition) {
            weatherRecognition.lang = voiceMap[window.globalLang] || 'en-US';
        }
    }

    if (langSelect) langSelect.addEventListener('change', changeLanguageHandler);
    if (homeLangSelect) homeLangSelect.addEventListener('change', changeLanguageHandler);
    
    updateTranslations(window.globalLang);

    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const browseBtn = document.getElementById('browse-btn');
    const previewImage = document.getElementById('preview-image');
    const uploadContent = document.querySelector('.upload-content');
    
    const predictBtn = document.getElementById('predict-btn');
    const clearBtn = document.getElementById('clear-btn');
    
    const loader = document.getElementById('loader');
    const resultsSection = document.getElementById('results');
    const predictionCard = document.getElementById('prediction-card');
    const resultIcon = document.getElementById('result-icon');
    const predictionText = document.getElementById('prediction-text');
    const remediesList = document.getElementById('remedies-list');
    const fertilizersList = document.getElementById('fertilizers-list');

    let currentFile = null;

    // --- Drag and Drop Logic ---
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        
        if (e.dataTransfer.files.length > 0) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    browseBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // Prevent triggering dropzone click
        fileInput.click();
    });

    dropZone.addEventListener('click', () => {
        fileInput.click();
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFile(e.target.files[0]);
        }
    });

    function handleFile(file) {
        if (!file.type.match('image.*')) {
            alert('Please select an image file (JPG, PNG).');
            return;
        }

        currentFile = file;
        predictBtn.disabled = false;
        clearBtn.style.display = 'inline-flex';
        
        // Hide results if showing
        resultsSection.style.display = 'none';

        // Show preview
        const reader = new FileReader();
        reader.onload = (e) => {
            previewImage.src = e.target.result;
            previewImage.style.display = 'block';
            uploadContent.style.opacity = '0'; // Hide text behind image
        };
        reader.readAsDataURL(file);
    }

    clearBtn.addEventListener('click', () => {
        currentFile = null;
        fileInput.value = '';
        previewImage.style.display = 'none';
        uploadContent.style.opacity = '1';
        predictBtn.disabled = true;
        clearBtn.style.display = 'none';
        resultsSection.style.display = 'none';
    });

    // --- Prediction Logic ---
    predictBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        // UI updates
        predictBtn.disabled = true;
        loader.style.display = 'flex';
        resultsSection.style.display = 'none';

        const formData = new FormData();
        formData.append('image', currentFile);
        formData.append('language', window.globalLang);

        try {
            const response = await fetch('/api/predict', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Failed to predict disease');
            }

            displayResults(data);

        } catch (error) {
            console.error('Error:', error);
            alert('Error analyzing image: ' + error.message);
        } finally {
            loader.style.display = 'none';
            predictBtn.disabled = false;
        }
    });

    function displayResults(data) {
        // Set styling based on healthy vs diseased
        predictionCard.className = 'prediction-card';
        if (data.is_healthy) {
            predictionCard.classList.add('healthy');
            resultIcon.className = 'ph ph-check-circle';
        } else {
            predictionCard.classList.add('disease');
            resultIcon.className = 'ph ph-warning-circle';
        }

        // Set text
        predictionText.textContent = data.translated_prediction || data.prediction;

        // --- Confidence & Severity ---
        const csRow = document.getElementById('confidence-severity-row');
        const confVal = document.getElementById('confidence-value');
        const confBar = document.getElementById('confidence-bar');
        const sevBadge = document.getElementById('severity-badge');
        const sevVal = document.getElementById('severity-value');
        
        if (data.confidence !== undefined && csRow) {
            csRow.style.display = 'flex';
            confVal.textContent = data.confidence;
            confBar.style.width = data.confidence + '%';
            // The classifier does not measure disease severity.
            if (sevBadge) sevBadge.style.display = 'none';
        }

        // Populate Remedies
        remediesList.innerHTML = '';
        data.remedies.forEach(remedy => {
            const li = document.createElement('li');
            li.textContent = remedy;
            remediesList.appendChild(li);
        });

        // Populate Fertilizers
        fertilizersList.innerHTML = '';
        data.fertilizers.forEach(fertilizer => {
            const li = document.createElement('li');
            li.textContent = fertilizer;
            fertilizersList.appendChild(li);
        });

        // Show section
        resultsSection.style.display = 'flex';
        
        // Scroll to results
        setTimeout(() => {
            resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    }

    // --- Tab Navigation Logic ---
    const navLinks = document.querySelectorAll('.nav-links li');
    const sections = document.querySelectorAll('.tab-section');
    const sidebar = document.querySelector('.sidebar');

    function switchTab(targetId) {
        // Update active link
        navLinks.forEach(nav => nav.classList.remove('active'));
        const targetLink = document.querySelector(`.nav-links li[data-target="${targetId}"]`);
        if (targetLink) targetLink.classList.add('active');
        
        // Update active section visibility
        sections.forEach(section => {
            section.style.display = section.id === targetId ? 'block' : 'none';
        });
        
        // Hide sidebar on home page
        if (targetId === 'home-section') {
            sidebar.style.display = 'none';
        } else {
            sidebar.style.display = 'flex';
        }
    }

    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = link.getAttribute('data-target');
            if (targetId) switchTab(targetId);
        });
    });

    // Home Page Feature Cards Navigation
    const featureCards = document.querySelectorAll('.feature-card');
    featureCards.forEach(card => {
        card.addEventListener('click', () => {
            const targetId = card.getAttribute('data-link');
            if (targetId) switchTab(targetId);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Make sure initial state is correct (only active section is block)
    const initialActive = document.querySelector('.tab-section.active') || sections[0];
    if (initialActive) {
        switchTab(initialActive.id);
    }

    // --- Chat Assistant Logic ---
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    const chatBox = document.getElementById('chat-box');
    const voiceBtn = document.getElementById('chat-voice-btn');
    const imgBtn = document.getElementById('chat-img-btn');
    const chatFileInput = document.getElementById('chat-file-input');
    const previewArea = document.getElementById('chat-preview-area');
    const imgPreview = document.getElementById('chat-img-preview');
    const removeImgBtn = document.getElementById('remove-chat-img');

    let selectedChatFile = null;

    // Speech Recognition Setup
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognition = null;
    if (SpeechRecognition) {
        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
            voiceBtn.classList.add('listening');
        };

        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            chatInput.value += (chatInput.value ? ' ' : '') + transcript;
        };

        recognition.onerror = (event) => {
            console.error('Speech recognition error:', event.error);
            voiceBtn.classList.remove('listening');
        };

        recognition.onend = () => {
            voiceBtn.classList.remove('listening');
        };
    } else {
        voiceBtn.style.display = 'none'; // Hide if not supported
    }

    voiceBtn.addEventListener('click', () => {
        if (recognition) {
            if (voiceBtn.classList.contains('listening')) {
                recognition.stop();
            } else {
                recognition.start();
            }
        }
    });

    // Image Upload Setup
    imgBtn.addEventListener('click', () => chatFileInput.click());

    chatFileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            selectedChatFile = e.target.files[0];
            const reader = new FileReader();
            reader.onload = (e) => {
                imgPreview.src = e.target.result;
                previewArea.style.display = 'flex';
            };
            reader.readAsDataURL(selectedChatFile);
        }
    });

    removeImgBtn.addEventListener('click', () => {
        selectedChatFile = null;
        chatFileInput.value = '';
        previewArea.style.display = 'none';
        imgPreview.src = '';
    });

    function appendMessage(sender, text, imgSrc = null) {
        const msgDiv = document.createElement('div');
        msgDiv.className = `chat-message ${sender}`;
        
        const avatar = document.createElement('div');
        avatar.className = 'avatar';
        avatar.innerHTML = sender === 'bot' ? '<i class="ph ph-robot"></i>' : '<i class="ph ph-user"></i>';
        
        const content = document.createElement('div');
        content.className = 'msg-content';
        
        let innerHtml = '';
        if (imgSrc) {
            innerHtml += `<img src="${imgSrc}" alt="Attached image">`;
        }
        
        if (sender === 'bot' && window.marked) {
            innerHtml += safeMarkdown(text);
        } else if (text) {
            innerHtml += `<p>${escapeText(text)}</p>`;
        }
        
        content.innerHTML = innerHtml;
        
        msgDiv.appendChild(avatar);
        msgDiv.appendChild(content);
        chatBox.appendChild(msgDiv);
        
        // Scroll to bottom
        chatBox.scrollTop = chatBox.scrollHeight;
    }

    async function handleSendMessage() {
        const message = chatInput.value.trim();
        if (!message && !selectedChatFile) return;

        // Display user message
        const imgSrc = selectedChatFile ? imgPreview.src : null;
        appendMessage('user', message, imgSrc);
        
        // Store and reset inputs
        const msgToSend = message;
        const fileToSend = selectedChatFile;
        
        chatInput.value = '';
        removeImgBtn.click(); // Reset image inputs
        
        // Add loading indicator
        const loadingId = 'loading-' + Date.now();
        appendMessage('bot', '<div class="spinner" style="width: 20px; height: 20px; border-width: 2px;"></div>');
        const loadingMsg = chatBox.lastElementChild;

        try {
            const formData = new FormData();
            if (msgToSend) formData.append('message', msgToSend);
            if (fileToSend) formData.append('image', fileToSend);
            formData.append('language', window.globalLang);

            const response = await fetch('/api/chat', {
                method: 'POST',
                // Don't set Content-Type header; browser automatically sets it to multipart/form-data with boundary
                body: formData
            });
            const data = await response.json();
            
            // Remove loading
            chatBox.removeChild(loadingMsg);
            
            if (!response.ok) throw new Error(data.error || 'Failed to get response');
            
            appendMessage('bot', data.reply);
        } catch (error) {
            chatBox.removeChild(loadingMsg);
            appendMessage('bot', `**Error:** ${error.message}`);
        }
    }

    sendBtn.addEventListener('click', handleSendMessage);
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleSendMessage();
    });

    // --- Weather Logic ---
    const locationInput = document.getElementById('location-input');
    const weatherBtn = document.getElementById('weather-btn');
    const weatherVoiceBtn = document.getElementById('weather-voice-btn');
    const weatherLoader = document.getElementById('weather-loader');
    const weatherResults = document.getElementById('weather-results');
    
    // Elements to populate
    const wTemp = document.getElementById('w-temp');
    const wDesc = document.getElementById('w-desc');
    const wHumidity = document.getElementById('w-humidity');
    const wAdvisory = document.getElementById('w-advisory');
    const forecastGrid = document.getElementById('forecast-grid');

    // Weather Speech Recognition
    let weatherRecognition = null;
    if (SpeechRecognition) {
        weatherRecognition = new SpeechRecognition();
        weatherRecognition.continuous = false;
        weatherRecognition.interimResults = false;
        weatherRecognition.lang = 'en-US';

        weatherRecognition.onstart = () => {
            weatherVoiceBtn.classList.add('listening');
        };

        weatherRecognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            locationInput.value = transcript.replace(/[.,]/g, ''); // remove punctuation
            // Automatically trigger search
            weatherBtn.click();
        };

        weatherRecognition.onerror = (event) => {
            console.error('Weather speech error:', event.error);
            weatherVoiceBtn.classList.remove('listening');
        };

        weatherRecognition.onend = () => {
            weatherVoiceBtn.classList.remove('listening');
        };
    } else {
        weatherVoiceBtn.style.display = 'none';
    }

    weatherVoiceBtn.addEventListener('click', () => {
        if (weatherRecognition) {
            if (weatherVoiceBtn.classList.contains('listening')) {
                weatherRecognition.stop();
            } else {
                weatherRecognition.start();
            }
        }
    });

    locationInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') weatherBtn.click();
    });

    weatherBtn.addEventListener('click', async () => {
        const location = locationInput.value.trim();
        if (!location) {
            alert('Please enter a location');
            return;
        }

        weatherLoader.style.display = 'flex';
        weatherResults.style.display = 'none';

        try {
            const response = await fetch('/api/weather', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ location: location, language: window.globalLang })
            });
            const data = await response.json();
            
            if (!response.ok) throw new Error(data.error || 'Failed to fetch weather data');

            // Populate current weather
            wTemp.textContent = `${data.weather.temp}°C`;
            wDesc.textContent = data.weather.description;
            wHumidity.textContent = data.weather.humidity;
            
            // Populate Forecast
            forecastGrid.innerHTML = '';
            if (data.forecast && data.forecast.length > 0) {
                data.forecast.forEach(day => {
                    const dateObj = new Date(day.date);
                    const locale = { en: 'en-US', hi: 'hi-IN', pa: 'pa-IN' }[window.globalLang] || 'en-US';
                    const dayName = dateObj.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
                    
                    const card = document.createElement('div');
                    card.className = 'forecast-card';
                    card.innerHTML = `
                        <div class="forecast-date">${dayName}</div>
                        <div class="forecast-icon"><img src="https:${day.icon}" alt="${day.condition}"></div>
                        <div class="forecast-temp">${day.max_temp}° / ${day.min_temp}°</div>
                        <div class="forecast-desc">${day.condition}</div>
                    `;
                    forecastGrid.appendChild(card);
                });
            } else {
                forecastGrid.textContent = window.translate('noForecast');
            }

            // Populate Advisory
            wAdvisory.innerHTML = safeMarkdown(data.advisory);
            
            // Show results
            weatherResults.style.display = 'flex';
        } catch (error) {
            alert(`Error: ${error.message}`);
        } finally {
            weatherLoader.style.display = 'none';
        }
    });

    // --- Crop Guidebook Logic ---
    const cropInput = document.getElementById('crop-input');
    const soilInput = document.getElementById('soil-input');
    const cropVoiceBtn = document.getElementById('crop-voice-btn');
    const soilVoiceBtn = document.getElementById('soil-voice-btn');
    const generateGuideBtn = document.getElementById('generate-guide-btn');
    const guidebookLoader = document.getElementById('guidebook-loader');
    const guidebookResults = document.getElementById('guidebook-results');
    const guidebookDocument = document.getElementById('guidebook-document');
    const downloadPdfBtn = document.getElementById('download-pdf-btn');

    // Guidebook Speech Recognition Function
    function setupVoiceInput(btnElement, inputElement) {
        if (!SpeechRecognition) {
            btnElement.style.display = 'none';
            return;
        }
        
        let localRecog = new SpeechRecognition();
        localRecog.continuous = false;
        localRecog.interimResults = false;
        const voiceMap = { en: 'en-US', hi: 'hi-IN', pa: 'pa-IN' };
        localRecog.lang = voiceMap[window.globalLang] || 'en-US';

        localRecog.onstart = () => btnElement.classList.add('listening');
        
        localRecog.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            inputElement.value = transcript.replace(/[.,]/g, '');
        };
        
        localRecog.onerror = (e) => {
            console.error('Speech error:', e);
            btnElement.classList.remove('listening');
        };
        
        localRecog.onend = () => btnElement.classList.remove('listening');

        btnElement.addEventListener('click', () => {
            localRecog.lang = voiceMap[window.globalLang] || 'en-US';
            if (btnElement.classList.contains('listening')) {
                localRecog.stop();
            } else {
                localRecog.start();
            }
        });
    }

    setupVoiceInput(cropVoiceBtn, cropInput);
    setupVoiceInput(soilVoiceBtn, soilInput);

    generateGuideBtn.addEventListener('click', async () => {
        const crop = cropInput.value.trim();
        const soil = soilInput.value.trim();
        
        if (!crop || !soil) {
            alert('Please enter both Crop Name and Soil Type.');
            return;
        }

        guidebookLoader.style.display = 'flex';
        guidebookResults.style.display = 'none';

        try {
            const response = await fetch('/api/guidebook', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ crop: crop, soil: soil, language: globalLang })
            });
            const data = await response.json();
            
            if (!response.ok) throw new Error(data.error || 'Failed to generate guidebook');

            guidebookDocument.innerHTML = safeMarkdown(data.guide);
            guidebookResults.style.display = 'block';
            
        } catch (error) {
            alert(`Error: ${error.message}`);
        } finally {
            guidebookLoader.style.display = 'none';
        }
    });

    // PDF Download Logic
    downloadPdfBtn.addEventListener('click', () => {
        const element = document.getElementById('guidebook-document');
        const cropName = cropInput.value.trim() || 'Crop';
        
        const opt = {
            margin:       10,
            filename:     `${cropName}_Farming_Guide.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
            jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        // Add loading state to button
        const originalText = downloadPdfBtn.innerHTML;
        downloadPdfBtn.innerHTML = '<i class="ph ph-spinner spin"></i> Generating...';
        downloadPdfBtn.disabled = true;

        html2pdf().set(opt).from(element).save().then(() => {
            downloadPdfBtn.innerHTML = originalText;
            downloadPdfBtn.disabled = false;
        }).catch(err => {
            console.error('PDF Error:', err);
            alert('Error generating PDF.');
            downloadPdfBtn.innerHTML = originalText;
            downloadPdfBtn.disabled = false;
        });
    });

    // --- Farming Economics Logic ---
    const ecoCropInput = document.getElementById('eco-crop-input');
    const ecoCropVoiceBtn = document.getElementById('eco-crop-voice-btn');
    const ecoSizeInput = document.getElementById('eco-size-input');
    const ecoUnitSelect = document.getElementById('eco-unit-select');
    const calculateEcoBtn = document.getElementById('calculate-eco-btn');
    const economicsLoader = document.getElementById('economics-loader');
    const economicsResults = document.getElementById('economics-results');
    const economicsDocument = document.getElementById('economics-document');

    // Setup voice for crop input
    setupVoiceInput(ecoCropVoiceBtn, ecoCropInput);

    calculateEcoBtn.addEventListener('click', async () => {
        const crop = ecoCropInput.value.trim();
        const landSize = ecoSizeInput.value.trim();
        const unit = ecoUnitSelect.value;
        
        if (!crop || !landSize) {
            alert('Please enter both Crop Name and Land Size.');
            return;
        }

        if (isNaN(landSize) || parseFloat(landSize) <= 0) {
            alert('Please enter a valid positive number for Land Size.');
            return;
        }

        economicsLoader.style.display = 'flex';
        economicsResults.style.display = 'none';

        try {
            const response = await fetch('/api/economics', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ crop: crop, land_size: landSize, unit: unit, language: globalLang })
            });
            const data = await response.json();
            
            if (!response.ok) throw new Error(data.error || 'Failed to calculate economics');

            economicsDocument.innerHTML = safeMarkdown(data.report);
            economicsResults.style.display = 'block';
            
        } catch (error) {
            alert(`Error: ${error.message}`);
        } finally {
            economicsLoader.style.display = 'none';
        }
    });

    // PDF Download Logic for Economics
    const ecoDownloadPdfBtn = document.getElementById('eco-download-pdf-btn');
    if (ecoDownloadPdfBtn) {
        ecoDownloadPdfBtn.addEventListener('click', () => {
            const element = document.getElementById('economics-document');
            const cropName = ecoCropInput.value.trim() || 'Economics';
            
            const opt = {
                margin:       10,
                filename:     `${cropName}_Economics_Report.pdf`,
                image:        { type: 'jpeg', quality: 0.98 },
                html2canvas:  { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
                jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
            };

            const originalText = ecoDownloadPdfBtn.innerHTML;
            ecoDownloadPdfBtn.innerHTML = '<i class="ph ph-spinner spin"></i> Generating...';
            ecoDownloadPdfBtn.disabled = true;

            html2pdf().set(opt).from(element).save().then(() => {
                ecoDownloadPdfBtn.innerHTML = originalText;
                ecoDownloadPdfBtn.disabled = false;
            }).catch(err => {
                console.error('PDF Error:', err);
                alert('Error generating PDF.');
                ecoDownloadPdfBtn.innerHTML = originalText;
                ecoDownloadPdfBtn.disabled = false;
            });
        });
    }

    // ===================== WATER FOOTPRINT =====================
    const wfBtn = document.getElementById('wf-calculate-btn');
    if (wfBtn) {
        wfBtn.addEventListener('click', async () => {
            const crop = document.getElementById('wf-crop').value;
            const area = document.getElementById('wf-area').value;
            if (!crop || !area) { alert('Please select a crop and enter the area.'); return; }

            const loader = document.getElementById('wf-loader');
            const results = document.getElementById('wf-results');
            loader.style.display = 'flex';
            results.style.display = 'none';
            wfBtn.disabled = true;

            try {
                const resp = await fetch('/api/water-footprint', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        cropType: crop,
                        region: document.getElementById('wf-region').value,
                        soilType: document.getElementById('wf-soil').value,
                        irrigationMethod: document.getElementById('wf-irrigation').value,
                        rainfall: parseFloat(document.getElementById('wf-rainfall').value) || 0,
                        temperature: parseFloat(document.getElementById('wf-temp').value) || 25,
                        humidity: parseFloat(document.getElementById('wf-humidity').value) || 50,
                        area: parseFloat(area)
                    })
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || 'Failed');

                document.getElementById('wf-total').textContent = data.totalWater + ' m³';
                document.getElementById('wf-daily').textContent = (data.dailyWater * 1000).toFixed(0) + ' L';
                document.getElementById('wf-weekly').textContent = (data.weeklyWater * 1000).toFixed(0) + ' L';

                const advisory = document.getElementById('wf-advisory');
                advisory.innerHTML = safeMarkdown(data.advisory);
                results.style.display = 'block';
            } catch (e) {
                alert('Error: ' + e.message);
            } finally {
                loader.style.display = 'none';
                wfBtn.disabled = false;
            }
        });
    }

    // ===================== MARKET ANALYSIS =====================
    const maBtn = document.getElementById('ma-analyze-btn');
    if (maBtn) {
        maBtn.addEventListener('click', async () => {
            const crop = document.getElementById('ma-crop').value.trim();
            if (!crop) { alert('Please enter a crop name.'); return; }

            const loader = document.getElementById('ma-loader');
            const results = document.getElementById('ma-results');
            loader.style.display = 'flex';
            results.style.display = 'none';
            maBtn.disabled = true;

            try {
                const resp = await fetch('/api/market-analysis', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        crop,
                        state: document.getElementById('ma-state').value.trim(),
                        language: window.globalLang || 'en'
                    })
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || 'Failed');

                const el = document.getElementById('ma-analysis');
                el.innerHTML = safeMarkdown(data.analysis);
                results.style.display = 'block';
            } catch (e) {
                alert('Error: ' + e.message);
            } finally {
                loader.style.display = 'none';
                maBtn.disabled = false;
            }
        });
    }

    // ===================== GOVERNMENT SCHEMES =====================
    async function fetchSchemes(query, state) {
        const loader = document.getElementById('gs-loader');
        const results = document.getElementById('gs-results');
        const gsBtn = document.getElementById('gs-ask-btn');
        loader.style.display = 'flex';
        results.style.display = 'none';
        if (gsBtn) gsBtn.disabled = true;

        try {
            const resp = await fetch('/api/govt-schemes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query, state: state || '', language: window.globalLang || 'en' })
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'Failed');

            const el = document.getElementById('gs-response');
            el.innerHTML = safeMarkdown(data.response);
            results.style.display = 'block';
        } catch (e) {
            alert('Error: ' + e.message);
        } finally {
            loader.style.display = 'none';
            if (gsBtn) gsBtn.disabled = false;
        }
    }

    const gsBtn = document.getElementById('gs-ask-btn');
    if (gsBtn) {
        gsBtn.addEventListener('click', () => {
            const query = document.getElementById('gs-query').value.trim();
            const state = document.getElementById('gs-state').value.trim();
            if (!query) { alert('Please enter a question.'); return; }
            fetchSchemes(query, state);
        });
    }
    document.querySelectorAll('.scheme-quick-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const q = btn.getAttribute('data-q');
            document.getElementById('gs-query').value = q;
            fetchSchemes(q, '');
        });
    });

    // ===================== CROP WASTE EXCHANGE =====================
    async function loadWasteListings() {
        const container = document.getElementById('we-listings');
        if (!container) return;
        container.innerHTML = `<div class="loader-container" style="display:flex;"><div class="spinner"></div><p>${window.translate('loadingListings')}</p></div>`;
        try {
            const resp = await fetch('/api/waste-exchange/list');
            const data = await resp.json();
            if (!data.listings || data.listings.length === 0) {
                container.innerHTML = `<p style="color:var(--text-muted); text-align:center; padding:2rem;">${window.translate('noListings')}</p>`;
                return;
            }
            container.innerHTML = data.listings.map(l => `
                <div class="waste-listing-item">
                    <div class="waste-listing-header">
                        <h4><i class="ph ph-leaf"></i> ${escapeText(l.type)}</h4>
                        <span class="waste-badge">${escapeText(l.use || window.translate('anyUseFallback'))}</span>
                    </div>
                    <div class="waste-listing-meta">
                        <span><i class="ph ph-package"></i> ${escapeText(l.quantity)}</span>
                        <span><i class="ph ph-map-pin"></i> ${escapeText(l.location)}</span>
                        <span><i class="ph ph-phone"></i> ${escapeText(l.contact || window.translate('notAvailable'))}</span>
                        <span><i class="ph ph-calendar"></i> ${escapeText(l.date || '')}</span>
                    </div>
                </div>
            `).join('');
        } catch (e) {
            container.textContent = window.translate('listingError');
        }
    }

    const wePostBtn = document.getElementById('we-post-btn');
    if (wePostBtn) {
        wePostBtn.addEventListener('click', async () => {
            const wasteType = document.getElementById('we-type').value;
            const quantity = document.getElementById('we-quantity').value.trim();
            const location = document.getElementById('we-location').value.trim();
            if (!wasteType || !quantity || !location) { alert('Please fill waste type, quantity and location.'); return; }

            wePostBtn.disabled = true;
            try {
                const resp = await fetch('/api/waste-exchange/post', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        wasteType,
                        quantity,
                        location,
                        contact: document.getElementById('we-contact').value.trim(),
                        useFor: document.getElementById('we-use').value
                    })
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error);
                document.getElementById('we-success').style.display = 'block';
                setTimeout(() => document.getElementById('we-success').style.display = 'none', 3000);
                loadWasteListings();
            } catch (e) {
                alert('Error: ' + e.message);
            } finally {
                wePostBtn.disabled = false;
            }
        });
    }

    const weRefreshBtn = document.getElementById('we-refresh-btn');
    if (weRefreshBtn) weRefreshBtn.addEventListener('click', loadWasteListings);
    
    // Auto-load waste listings when section is visited
    document.querySelectorAll('.nav-links li').forEach(link => {
        link.addEventListener('click', () => {
            if (link.getAttribute('data-target') === 'waste-exchange-section') loadWasteListings();
        });
    });
    document.querySelectorAll('.feature-card').forEach(card => {
        card.addEventListener('click', () => {
            if (card.getAttribute('data-link') === 'waste-exchange-section') loadWasteListings();
        });
    });

    // ===================== SOIL HEALTH =====================
    const shBtn = document.getElementById('sh-analyze-btn');
    if (shBtn) {
        shBtn.addEventListener('click', async () => {
            const soilType = document.getElementById('sh-soil-type').value;
            if (!soilType) { alert('Please select a soil type.'); return; }

            const loader = document.getElementById('sh-loader');
            const results = document.getElementById('sh-results');
            loader.style.display = 'flex';
            results.style.display = 'none';
            shBtn.disabled = true;

            try {
                const resp = await fetch('/api/soil-health', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        soilType,
                        phLevel: document.getElementById('sh-ph').value,
                        nitrogen: document.getElementById('sh-nitrogen').value,
                        phosphorus: document.getElementById('sh-phosphorus').value,
                        potassium: document.getElementById('sh-potassium').value,
                        organicMatter: document.getElementById('sh-organic').value,
                        location: document.getElementById('sh-location').value.trim(),
                        language: window.globalLang || 'en'
                    })
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || 'Failed');

                const el = document.getElementById('sh-report');
                el.innerHTML = safeMarkdown(data.report);
                results.style.display = 'block';
                results.scrollIntoView({ behavior: 'smooth' });
            } catch (e) {
                alert('Error: ' + e.message);
            } finally {
                loader.style.display = 'none';
                shBtn.disabled = false;
            }
        });
    }
});
