/* -------------------------
  CONFIG (insert your key here)
---------------------------- */
const GEMINI_API_KEY = "AIzaSyD-xqaQBU-OeGP7QEf7Qa8emjQlgEJd2OE";

/* -------------------------
  STATE + ELEMENTS
---------------------------- */
let selectedRole = null;
let roleData = null;
const chatbox = document.getElementById("chatbox");
const roleStatus = document.getElementById("roleStatus");
const suggestionsEl = document.getElementById("suggestions");
const recentList = document.getElementById("recentList");

/* -------------------------
  UI HELPERS
---------------------------- */
function scrollChatToBottom(){ chatbox.scrollTop = chatbox.scrollHeight; }

function addMessageElement(text, who="bot", options={}) {
  const wrapper = document.createElement("div");
  wrapper.className = `msg ${who}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  // If text contains image URLs, split and render images
  const parts = splitTextAndImages(text);
  parts.forEach(p=>{
    if (p.type === 'img') {
      const img = document.createElement("img");
      img.src = p.src;
      img.className = "chatbot-image";
      bubble.appendChild(img);
    } else {
      const span = document.createElement("div");
      span.innerHTML = p.text.replace(/\n/g,'<br>');
      bubble.appendChild(span);
    }
  });

  wrapper.appendChild(bubble);
  chatbox.appendChild(wrapper);
  scrollChatToBottom();
  return bubble;
}

function addUserMessage(text){
  const el = addMessageElement(text, "user");
  return el;
}
function addBotMessagePlaceholder(){
  const bubble = addMessageElement("...", "bot");
  return bubble;
}
function addSystem(text){ addMessageElement(`<span style="color:var(--muted)">${text}</span>`,'bot'); }

/* Splits text into blocks and extracts image URLs (supports common extensions). */
function splitTextAndImages(text){
  const urlRegex = /(https?:\/\/[^\s]+(?:png|jpg|jpeg|gif|webp))/gi;
  const parts = [];
  let lastIndex = 0;
  let match;
  while ((match = urlRegex.exec(text)) !== null) {
    const idx = match.index;
    if (idx > lastIndex) {
      parts.push({type:'text', text: text.slice(lastIndex, idx)});
    }
    parts.push({type:'img', src: match[0]});
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < text.length) parts.push({type:'text', text: text.slice(lastIndex)});
  return parts;
}

/* streaming typing effect: reveal text into a bubble */
async function streamTextToBubble(bubbleEl, text, speed=14){
  bubbleEl.innerHTML = ""; // clear placeholder
  const parts = splitTextAndImages(text);
  for (const p of parts) {
    if (p.type === 'img') {
      const img = document.createElement('img');
      img.src = p.src;
      img.className = 'chatbot-image';
      bubbleEl.appendChild(img);
      await new Promise(r=>setTimeout(r, 350)); // small pause after image
      continue;
    }
    const chunk = document.createElement('div');
    bubbleEl.appendChild(chunk);
    for (let i=0;i<p.text.length;i++){
      chunk.innerHTML = p.text.slice(0,i+1).replace(/\n/g,'<br>');
      scrollChatToBottom();
      await new Promise(r=>setTimeout(r, speed));
    }
  }
}

/* -------------------------
  ROLE SELECTION + LOAD JSON
---------------------------- */
document.querySelectorAll(".role-btn").forEach(btn=>{
  btn.addEventListener('click', async ()=> {
    document.querySelectorAll(".role-btn").forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');

    selectedRole = btn.dataset.role;
    roleStatus.innerText = `Current role: ${selectedRole}`;
    addSystem(`Loading ${selectedRole} knowledge...`);
    await loadRoleJSON(selectedRole);
    addSystem(`Loaded ${selectedRole}.`);
    buildSuggestionsFromRole();
  });
});

async function loadRoleJSON(role){
  try {
    const res = await fetch(`${role}.json`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    roleData = await res.json();
  } catch (err) {
    addSystem(`Error loading role file: ${err.message}`);
    roleData = null;
  }
}

/* -------------------------
  SUGGESTIONS (auto-complete chips)
---------------------------- */
function buildSuggestionsFromRole(){
  suggestionsEl.innerHTML = "";
  if (!roleData) return;
  const keywords = new Set();
  for (const k in roleData.intents){
    const intent = roleData.intents[k];
    if (intent.keywords) intent.keywords.forEach(kw => keywords.add(kw));
  }
  Array.from(keywords).slice(0,16).forEach(kw=>{
    const btn = document.createElement('button');
    btn.className = 'suggestion-btn';
    btn.textContent = kw;
    btn.addEventListener('click', ()=> {
      document.getElementById('inputBox').value = kw;
      handleUserMessage();
    });
    suggestionsEl.appendChild(btn);
  });
}

/* live suggestions as user types (fuzzy) */
document.getElementById('inputBox').addEventListener('input', (e)=>{
  const q = e.target.value.toLowerCase().trim();
  const container = suggestionsEl;
  if (!roleData || !q) return buildSuggestionsFromRole();
  container.innerHTML = '';
  const matches = [];
  for (const k in roleData.intents){
    roleData.intents[k].keywords.forEach(kw=>{
      if (kw.toLowerCase().includes(q) && !matches.includes(kw)) matches.push(kw);
    });
  }
  matches.slice(0,12).forEach(kw=>{
    const b = document.createElement('button');
    b.className='suggestion-btn';
    b.textContent = kw;
    b.onclick = ()=> { document.getElementById('inputBox').value = kw; handleUserMessage();};
    container.appendChild(b);
  });
});

/* -------------------------
  FIND INTENT (improved fuzzy)
---------------------------- */
function findIntent(question){
  if (!roleData) return null;
  const q = question.toLowerCase();

  // exact / keyword match
  for (const name in roleData.intents){
    const intent = roleData.intents[name];
    for (const kw of intent.keywords){
      if (q.includes(kw.toLowerCase())) return intent;
    }
  }

  // word-overlap fuzzy
  const qWords = q.split(/\s+/).filter(Boolean);
  let best = null, bestScore = 0;
  for (const name in roleData.intents){
    const intent = roleData.intents[name];
    const kText = intent.keywords.join(' ');
    const kWords = kText.split(/\s+/);
    let score = 0;
    qWords.forEach(w=> { if (kWords.includes(w)) score++; });
    if (score > bestScore){ bestScore = score; best = intent; }
  }
  if (bestScore >= 1) return best;
  return null;
}

/* -------------------------
  GEMINI CALL (with debug + generation config)
---------------------------- */
async function askGemini(prompt) {
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + GEMINI_API_KEY,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }]
            }
          ]
        })
      }
    );

    const data = await response.json();
    console.log("Gemini Response:", data);

    const output =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ??
      data?.error?.message ??
      "No response from Gemini.";

    return output;

  } catch (err) {
    return "Gemini request error: " + err.message;
  }
}







/* -------------------------
  VOICE INPUT (Web Speech API)
---------------------------- */
let recognition = null;
let micActive = false;
if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRec();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-IN';

  recognition.onresult = (ev) => {
    const text = ev.results[0][0].transcript;
    document.getElementById('inputBox').value = text;
    handleUserMessage();
  };
  recognition.onerror = (e) => { console.warn('Speech error', e); addSystem('Voice error: ' + e.error); };
} else {
  addSystem('Voice input not supported in this browser.');
}

const micBtn = document.getElementById('micBtn');
micBtn.addEventListener('click', ()=>{
  if (!recognition) { addSystem('Voice not available'); return; }
  if (!micActive) {
    recognition.start();
    micActive = true;
    micBtn.classList.add('active');
    micBtn.textContent = '🎙️';
  } else {
    recognition.stop();
    micActive = false;
    micBtn.classList.remove('active');
    micBtn.textContent = '🎤';
  }
});

/* -------------------------
  MAIN HANDLER + UI flow
---------------------------- */
const inputBox = document.getElementById('inputBox');
document.getElementById('sendBtn').addEventListener('click', handleUserMessage);
inputBox.addEventListener('keydown', e => { if (e.key === 'Enter') handleUserMessage(); });
document.getElementById('clearBtn').addEventListener('click', ()=> { chatbox.innerHTML = ''; addSystem('Chat cleared.'); });

async function handleUserMessage(){
  const text = inputBox.value.trim();
  if (!text) return;
  addUserMessage(text);
  inputBox.value = '';

  // add to recent
  addRecent(text);

  if (!selectedRole){
    addSystem('Please select a role first.');
    return;
  }

  // 1 local intent
  const intent = findIntent(text);
  if (intent){
    const botBubble = addBotMessagePlaceholder();
    await streamTextToBubble(botBubble, formatSteps(intent.steps));
    return;
  }

  // 2 fallback to Gemini (AI)
  const placeholder = addBotMessagePlaceholder();
  const aiText = await askGemini(text);
  await streamTextToBubble(placeholder, aiText);
}

/* formats array of steps into numbered paragraph string */
function formatSteps(steps){
  return steps.map((s,i)=> `${i+1}. ${s}`).join('\n\n');
}

/* recent queries */
function addRecent(q){
  const div = document.createElement('div');
  div.className = 'recent-item';
  div.textContent = q;
  recentList.prepend(div);
  // keep only 10
  while (recentList.childElementCount > 10) recentList.removeChild(recentList.lastChild);
}

/* -------------------------
  DARK MODE TOGGLE
---------------------------- */
const darkToggle = document.getElementById('darkToggle');
darkToggle.addEventListener('click', ()=>{
  document.body.classList.toggle('dark');
});

/* -------------------------
  INITIALIZE
---------------------------- */
addSystem('Welcome — select a role and ask anything. Suggestions available after role load.');
// optionally pre-load student.json if you want:
// loadRoleJSON('student').then(()=>buildSuggestionsFromRole());
