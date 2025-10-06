const statusTextElement = document.getElementById("statusText");
const orbElement = document.getElementById("orb");
const transcriptElement = document.getElementById("transcript");
const responseElement = document.getElementById("response");
const listenButton = document.getElementById("listenBtn");
const enableVisualizationButton = document.getElementById("muteVizBtn");
const textInputElement = document.getElementById("textInput");
const sendButton = document.getElementById("sendBtn");
const voiceSelectElement = document.getElementById("voiceSelect");
const rateRangeElement = document.getElementById("rateRange");
const pitchRangeElement = document.getElementById("pitchRange");

const SpeechRecognitionConstructor = window.SpeechRecognition || window.webkitSpeechRecognition;
const supportsSpeechRecognition = Boolean(SpeechRecognitionConstructor);
const speechSynthesisApi = window.speechSynthesis;

let currentRecognitionInstance = null;
let isListeningForSpeech = false;
let hasInitializedVisualization = false;
let audioContext = null;
let microphoneStream = null;
let microphoneAnalyserNode = null;
let analyserFrequencyData = null;
let animationFrameId = null;

function setStatus(text) {
  statusTextElement.textContent = text;
}

function appendTranscript(text) {
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  transcriptElement.appendChild(paragraph);
  transcriptElement.scrollTop = transcriptElement.scrollHeight;
}

function setResponse(text) {
  responseElement.textContent = "";
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  responseElement.appendChild(paragraph);
  responseElement.scrollTop = responseElement.scrollHeight;
}

function getPreferredVoice(voices) {
  const englishVoices = voices.filter(v => /en[-_]/i.test(v.lang));
  const priorityNames = ["Google US English", "Microsoft Aria Online (Natural)", "Samantha", "Alex", "Daniel"];
  for (const name of priorityNames) {
    const found = voices.find(v => v.name.includes(name));
    if (found) return found;
  }
  return englishVoices[0] || voices[0] || null;
}

function populateVoiceSelect() {
  const voices = speechSynthesisApi.getVoices();
  voiceSelectElement.innerHTML = "";
  voices
    .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
    .forEach((voice, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${voice.name} — ${voice.lang}`;
      if (/en[-_]/i.test(voice.lang) && voice.default) option.selected = true;
      voiceSelectElement.appendChild(option);
    });

  if (!voiceSelectElement.value && voices.length > 0) {
    const preferred = getPreferredVoice(voices);
    const preferredIndex = voices.indexOf(preferred);
    voiceSelectElement.value = String(Math.max(preferredIndex, 0));
  }
}

function speak(text) {
  if (!speechSynthesisApi) return;
  const voices = speechSynthesisApi.getVoices();
  const selectedIndex = Number(voiceSelectElement.value || 0);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voices[selectedIndex] || getPreferredVoice(voices);
  utterance.rate = Number(rateRangeElement.value || 1);
  utterance.pitch = Number(pitchRangeElement.value || 1);

  utterance.onstart = () => {
    orbElement.classList.add("speaking");
  };
  utterance.onend = () => {
    orbElement.classList.remove("speaking");
  };

  speechSynthesisApi.cancel();
  speechSynthesisApi.speak(utterance);
}

async function ensureVisualizationInitialized() {
  if (hasInitializedVisualization) return true;
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    microphoneStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

    const microphoneSource = audioContext.createMediaStreamSource(microphoneStream);
    microphoneAnalyserNode = audioContext.createAnalyser();
    microphoneAnalyserNode.fftSize = 1024;
    microphoneAnalyserNode.smoothingTimeConstant = 0.85;

    analyserFrequencyData = new Uint8Array(microphoneAnalyserNode.frequencyBinCount);
    microphoneSource.connect(microphoneAnalyserNode);

    hasInitializedVisualization = true;
    enableVisualizationButton.setAttribute("aria-pressed", "true");
    enableVisualizationButton.textContent = "🔊 Disable Orb Viz";

    startOrbAnimationLoop();
    return true;
  } catch (error) {
    console.error("Unable to initialize audio visualization", error);
    setStatus("Mic visualization unavailable: permission or device issue.");
    return false;
  }
}

function startOrbAnimationLoop() {
  cancelOrbAnimationLoop();
  const animate = () => {
    if (!microphoneAnalyserNode) return;
    microphoneAnalyserNode.getByteTimeDomainData(analyserFrequencyData);

    let sumSquares = 0;
    for (let i = 0; i < analyserFrequencyData.length; i++) {
      const value = analyserFrequencyData[i] - 128;
      sumSquares += value * value;
    }
    const rootMeanSquare = Math.sqrt(sumSquares / analyserFrequencyData.length) / 128;

    const clampedRms = Math.max(0, Math.min(rootMeanSquare * 3, 1));
    const scale = 1 + clampedRms * 0.45;
    const glow = 0.6 + clampedRms * 1.2;

    orbElement.style.setProperty("--orb-scale", String(scale));
    orbElement.style.setProperty("--orb-glow", String(glow));

    animationFrameId = requestAnimationFrame(animate);
  };
  animationFrameId = requestAnimationFrame(animate);
}

function cancelOrbAnimationLoop() {
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  animationFrameId = null;
}

function stopVisualization() {
  try {
    cancelOrbAnimationLoop();
    if (microphoneStream) {
      microphoneStream.getTracks().forEach(t => t.stop());
    }
  } catch { /* noop */ }
  microphoneStream = null;
  microphoneAnalyserNode = null;
  audioContext = null;
  hasInitializedVisualization = false;
  enableVisualizationButton.setAttribute("aria-pressed", "false");
  enableVisualizationButton.textContent = "🔊 Enable Orb Viz";
  orbElement.style.removeProperty("--orb-scale");
  orbElement.style.removeProperty("--orb-glow");
}

function createRecognition() {
  if (!supportsSpeechRecognition) return null;
  const recognition = new SpeechRecognitionConstructor();
  recognition.lang = (speechSynthesisApi?.getVoices().find(v => /en[-_]/i.test(v.lang))?.lang) || navigator.language || "en-US";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  return recognition;
}

function setListeningUiState(listening) {
  isListeningForSpeech = listening;
  listenButton.setAttribute("aria-pressed", String(listening));
  listenButton.textContent = listening ? "🛑 Stop Listening" : "🎙️ Start Listening";
  orbElement.classList.toggle("listening", listening);
}

function startListening() {
  if (!supportsSpeechRecognition) {
    setStatus("Speech recognition not supported in this browser.");
    return;
  }

  if (isListeningForSpeech) return;

  currentRecognitionInstance = createRecognition();
  if (!currentRecognitionInstance) {
    setStatus("Unable to access speech recognition.");
    return;
  }

  try {
    setListeningUiState(true);
    setStatus("Listening…");

    let accumulatedFinalTranscript = "";

    currentRecognitionInstance.onresult = (event) => {
      let interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          accumulatedFinalTranscript += result[0].transcript;
        } else {
          interimTranscript += result[0].transcript;
        }
      }
      if (interimTranscript) {
        appendTranscript("… " + interimTranscript.trim());
      }
      if (accumulatedFinalTranscript) {
        const finalText = accumulatedFinalTranscript.trim();
        appendTranscript(finalText);
        handleUserQuery(finalText);
        accumulatedFinalTranscript = "";
      }
    };

    currentRecognitionInstance.onerror = (event) => {
      setStatus(`Recognition error: ${event.error || "unknown"}`);
      stopListening();
    };

    currentRecognitionInstance.onend = () => {
      if (isListeningForSpeech) {
        stopListening();
      }
    };

    currentRecognitionInstance.start();
  } catch (error) {
    console.error("Error starting recognition", error);
    setStatus("Mic permission denied or unavailable.");
    stopListening();
  }
}

function stopListening() {
  try { currentRecognitionInstance?.stop?.(); } catch { /* noop */ }
  currentRecognitionInstance = null;
  setListeningUiState(false);
  setStatus("Ready");
}

function normalize(text) {
  return (text || "").toLowerCase().trim();
}

function tryExtractAfter(text, marker) {
  const index = text.indexOf(marker);
  if (index === -1) return null;
  return text.slice(index + marker.length).trim();
}

function openInNewTab(url) {
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch { /* noop */ }
}

function handleCommand(parsedText) {
  if (!parsedText) return false;

  if (/^(hi|hello|hey|yo)( jarvis)?$/.test(parsedText) || parsedText.includes("how are you")) {
    const message = "Hello, I'm Jarvis. How can I assist you today?";
    setResponse(message);
    speak(message);
    return true;
  }

  if (/(what'?s|what is) the time|time is it|current time/.test(parsedText)) {
    const now = new Date();
    const timeString = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const message = `It is ${timeString}.`;
    setResponse(message);
    speak(message);
    return true;
  }

  const openMatch = parsedText.match(/^open (.+)$/);
  if (openMatch) {
    const target = openMatch[1].trim();
    const knownSites = {
      youtube: "https://www.youtube.com",
      google: "https://www.google.com",
      github: "https://github.com",
      twitter: "https://x.com",
      x: "https://x.com",
      reddit: "https://www.reddit.com",
      gmail: "https://mail.google.com"
    };
    const siteKey = target.replace(/\s+/g, "");
    const url = knownSites[siteKey] || (target.startsWith("http") ? target : `https://${siteKey}.com`);
    openInNewTab(url);
    const message = `Opening ${target}.`;
    setResponse(message);
    speak(message);
    return true;
  }

  const searchFor = tryExtractAfter(parsedText, "search for ") || tryExtractAfter(parsedText, "google ");
  if (searchFor) {
    const url = `https://www.google.com/search?q=${encodeURIComponent(searchFor)}`;
    openInNewTab(url);
    const message = `Searching for ${searchFor}.`;
    setResponse(message);
    speak(message);
    return true;
  }

  const whoMatch = /(who are you|what are you|jarvis)/.test(parsedText);
  if (whoMatch) {
    const message = "I am Jarvis, your voice-enabled assistant with a glowing orb.";
    setResponse(message);
    speak(message);
    return true;
  }

  return false;
}

function handleUserQuery(rawText) {
  const parsedText = normalize(rawText);
  const handled = handleCommand(parsedText);
  if (!handled) {
    const message = "I heard you. I don't have a skill for that yet.";
    setResponse(message);
    speak(message);
  }
}

function safeTrimmedValue(input) {
  return (input.value || "").trim();
}

function wireEvents() {
  listenButton.addEventListener("click", async () => {
    if (isListeningForSpeech) {
      stopListening();
    } else {
      startListening();
      await ensureVisualizationInitialized();
    }
  });

  enableVisualizationButton.addEventListener("click", async () => {
    if (hasInitializedVisualization) {
      stopVisualization();
    } else {
      await ensureVisualizationInitialized();
    }
  });

  sendButton.addEventListener("click", () => {
    const text = safeTrimmedValue(textInputElement);
    if (!text) return;
    appendTranscript(text);
    handleUserQuery(text);
    textInputElement.value = "";
  });

  textInputElement.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      sendButton.click();
    }
  });

  if (!supportsSpeechRecognition) {
    listenButton.disabled = true;
    listenButton.title = "Speech recognition not supported in this browser.";
    setStatus("Speech recognition is unavailable; type instead.");
  }
}

function init() {
  wireEvents();

  if (speechSynthesisApi) {
    populateVoiceSelect();
    try { speechSynthesisApi.onvoiceschanged = populateVoiceSelect; } catch { /* noop */ }
  }

  setStatus("Ready");
}

init();
