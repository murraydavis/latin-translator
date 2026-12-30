import React, { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "classical_latin_api_entries_v1";
const API_KEY_STORAGE = "gemini_api_key_local_v1";
const LEGACY_KEY_STORAGE = "gemini_api_key_v1";
const SYNC_URL_STORAGE = "language_sync_url_v1";
const SYNC_TOKEN_STORAGE = "language_sync_token_v1";
const MODEL_NAME = "gemini-3.5-flash-lite";
const TTS_MODEL_NAME = "gemini-3.8-flash-tts";
const TTS_VOICE_NAME = "Charon";

const INITIAL_ENTRIES = [
  {
    id: "sample-latin-1",
    inputText: "Arma virumque cano, Troiae qui primus ab oris",
    macronizedText: "Arma virumque canō, Trōiae quī prīmus ab ōrīs",
    phonetic: "AR-mah | wi-ROOM-kweh | KAH-noh, | TROI-ai | kwee | PREE-moos | ab | OH-rees",
    latinSpeechScript: "Árma wirúmkwe kánō, Trṓiai kwī prī́mus ab ṓrīs.",
    translation: "Of arms and the man I sing, who first from the shores of Troy...",
    parsing:
      '• Arma — noun, neut. acc. pl. of arma, -ōrum ("arms, weapons")\n• virumque — noun, masc. acc. sg. of vir, virī ("man, hero") + enclitic conjunction -que ("and")\n• canō — verb, 1st sg. pres. act. ind. of canō, canere ("I sing")\n• Trōiae — proper noun, fem. gen. sg. of Trōia, -ae ("of Troy")\n• quī — relative pronoun, masc. nom. sg. of quī, quae, quod ("who")\n• prīmus — adjective, masc. nom. sg. of prīmus, -a, -um ("first")\n• ab — preposition + abl. ("from, away from")\n• ōrīs — noun, fem. abl. pl. of ōra, -ae ("shores, coasts")',
    source: "Vergil, Aeneid 1.1",
    updatedAt: "2026-12-30T12:00:00.000Z"
  }
];

function pcm16ToWavBlob(base64Pcm, sampleRate = 24000) {
  const binary = atob(base64Pcm);
  const pcmBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    pcmBytes[i] = binary.charCodeAt(i);
  }

  const buffer = new ArrayBuffer(44 + pcmBytes.length);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcmBytes.length, true);

  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Blob([buffer], { type: "audio/wav" });
}

function formatParsingBySentence(rawParsing, latinText) {
  const flatLines = Array.isArray(rawParsing)
    ? rawParsing.flat().map((s) => String(s).trim()).filter(Boolean)
    : String(rawParsing || "")
        .split(/\r?\n+/)
        .map((s) => s.trim())
        .filter(Boolean);

  if (!flatLines.length) return "";

  const sentences = String(latinText || "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) return flatLines.join("\n");

  const breakAfterIndices = new Set();
  let runningWords = 0;
  for (let i = 0; i < sentences.length - 1; i++) {
    const wordsInSentence = sentences[i]
      .replace(/[.,!?;:"“”‘’()[\]—–-]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    runningWords += wordsInSentence;
    if (runningWords > 0 && runningWords < flatLines.length) {
      breakAfterIndices.add(runningWords - 1);
    }
  }

  return flatLines
    .map((line, idx) => (breakAfterIndices.has(idx) ? line + "\n" : line))
    .join("\n");
}

export default function App() {
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem(API_KEY_STORAGE) || localStorage.getItem(LEGACY_KEY_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [syncUrl, setSyncUrl] = useState(() => {
    try {
      return localStorage.getItem(SYNC_URL_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [syncToken, setSyncToken] = useState(() => {
    try {
      return localStorage.getItem(SYNC_TOKEN_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [showSettings, setShowSettings] = useState(() => {
    try {
      return !(localStorage.getItem(API_KEY_STORAGE) || localStorage.getItem(LEGACY_KEY_STORAGE));
    } catch {
      return true;
    }
  });

  const [entries, setEntries] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) return list;
      }
    } catch {}
    return INITIAL_ENTRIES;
  });

  const [activeId, setActiveId] = useState(INITIAL_ENTRIES[0].id);
  const [inputText, setInputText] = useState(INITIAL_ENTRIES[0].inputText);
  const [macronizedText, setMacronizedText] = useState(INITIAL_ENTRIES[0].macronizedText);
  const [phonetic, setPhonetic] = useState(INITIAL_ENTRIES[0].phonetic);
  const [latinSpeechScript, setLatinSpeechScript] = useState(INITIAL_ENTRIES[0].latinSpeechScript || "");
  const [translation, setTranslation] = useState(INITIAL_ENTRIES[0].translation);
  const [parsing, setParsing] = useState(INITIAL_ENTRIES[0].parsing);
  const [source, setSource] = useState(INITIAL_ENTRIES[0].source || "");

  const [loading, setLoading] = useState(false);
  const [audioState, setAudioState] = useState("idle"); // "idle" | "loading" | "playing"
  const [syncing, setSyncing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedField, setCopiedField] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const autoTimerRef = useRef(null);
  const requestSeqRef = useRef(0);
  const activeAudioRef = useRef(null);
  const activeAudioUrlRef = useRef(null);
  const audioCacheRef = useRef(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {}
  }, [entries]);

  useEffect(() => {
    if (syncUrl.trim() && syncToken.trim()) {
      syncWithCloud("sync", entries, null, true);
    }
    return () => stopActiveAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopActiveAudio() {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
    setAudioState("idle");
  }

  function handleApiKeyChange(val) {
    setApiKey(val);
    try {
      const trimmed = val.trim();
      localStorage.setItem(API_KEY_STORAGE, trimmed);
      localStorage.setItem(LEGACY_KEY_STORAGE, trimmed);
    } catch {}
  }

  function handleSyncUrlChange(val) {
    setSyncUrl(val);
    try {
      localStorage.setItem(SYNC_URL_STORAGE, val.trim());
    } catch {}
  }

  function handleSyncTokenChange(val) {
    setSyncToken(val);
    try {
      localStorage.setItem(SYNC_TOKEN_STORAGE, val.trim());
    } catch {}
  }

  function toast(m) {
    setStatusMsg(m);
    setTimeout(() => setStatusMsg((cur) => (cur === m ? "" : cur)), 3200);
  }

  async function syncWithCloud(action = "sync", localList = entries, deleteId = null, silent = false) {
    const url = syncUrl.trim();
    const token = syncToken.trim();
    if (!url || !token) return;

    setSyncing(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          token,
          app: "latin",
          action,
          entries: localList,
          id: deleteId
        })
      });
      const data = await res.json();
      if (!data.ok) {
        if (!silent) toast("Sync error: " + (data.error || "Unknown error"));
        return;
      }
      if (Array.isArray(data.entries)) {
        setEntries(data.entries);
        if (!silent) toast(`Synced (${data.entries.length} entries)`);
      }
    } catch (err) {
      if (!silent) toast("Sync failed: " + (err?.message || "Network error"));
    } finally {
      setSyncing(false);
    }
  }

  async function runAnalyze(rawSource) {
    const cleanInput = String(rawSource || "").trim();
    if (!cleanInput) {
      setMacronizedText("");
      setPhonetic("");
      setLatinSpeechScript("");
      setTranslation("");
      setParsing("");
      setSource("");
      return null;
    }

    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setShowSettings(true);
      toast("Paste your Gemini API key above first");
      return null;
    }

    const seq = ++requestSeqRef.current;
    const wordCount = cleanInput.split(/\s+/).filter(Boolean).length;
    const shouldParse = wordCount <= 35;

    setLoading(true);
    setStatusMsg("");

    const systemPrompt = `You are an expert Classical Latin philologist and translator.
The user will provide Classical Latin text (typically without macrons, or partially macronized).

Return valid JSON with exactly six fields:
- "macronizedLatin": Reproduce the exact input Latin text with complete, accurate Classical Latin macrons (ā, ē, ī, ō, ū, ȳ) on all long vowels, including standard hidden quantities before consonant clusters (e.g., ēst, māgnus, rēx, lēx, pāx, ōrdō). Preserve original capitalization and punctuation.
- "phonetic": Clear English phonetic pronunciation guide reflecting Restored Classical Latin pronunciation, using " | " between words, hyphens between syllables, and ALL-CAPS for the stressed syllable (e.g., "AR-mah | wi-ROOM-kweh | KAH-noh, | TROI-ai | kwee | PREE-moos | ab | OH-rees"). Always use hard C (K), hard G, consonantal V as W, AE as AI, OE as OI, and rolled/tapped R.
- "latinSpeechScript": Restored 1st-century BCE Classical Latin phonetic transcription for neural text-to-speech synthesis so the voice never uses Ecclesiastical/Italianate Latin: spell consonantal v as w, hard c as k, ae as ai, oe as oi, ti+vowel as ti (never tsi), preserve macrons on long vowels, and mark primary word stress with acute accents (e.g., "Árma wirúmkwe kánō, Trṓiai kwī prī́mus ab ṓrīs."). Output ONLY the phonetic utterance itself with punctuation, no explanations.
- "translation": Natural, accurate English translation of the word, phrase, or sentence (if a single word, give the primary meaning followed by 1–2 common nuances in parentheses).
- "parsing": ${
      shouldParse
        ? `An array of concise word-by-word morphological gloss strings (one string per word in order, NO markdown tables). Each word string must follow: "• [Macronized Latin form] — [part of speech], [gender/case/number or tense/voice/mood/person/number] of [dictionary lemma with macrons] (\\"[contextual gloss]\\")" or for uninflected words: "• [Macronized Latin form] — [part of speech] (\\"[gloss]\\")".`
        : `An empty array [] because the input exceeds 35 words.`
    }
- "source": Identify the origin using standard classical citation formats, and whenever you use scholarly abbreviations or corpus sigla (such as CIL, ILS, fr., Skutsch, Warmington, Ribbeck, OCT), include a brief plain-English explanation in parentheses:
  1. Literary works: Author, title, and book/chapter/section or line citation (e.g., "Vergil, Aeneid 1.1" or "Julius Caesar, De Bello Gallico 1.1.1").
  2. Fragments & Archaic Latin: Author/compiler and fragment numbering with unpacked sigla (e.g., "Ennius, Annales fr. 156 Skutsch (fragment 156 in Otto Skutsch's critical edition)").
  3. Inscriptions, Monuments & Coins: Standard corpus ID and/or monument with unpacked sigla (e.g., "CIL VI 960 (Corpus Inscriptionum Latinarum, Vol. VI [Rome], inscription 960 — Trajan's Column)" or "SPQR (Senātus Populusque Rōmānus — Roman Republic & Empire civic motto)").
  4. Classical Proverbs & Maxims: Standard attribution or witness (e.g., "Publilius Syrus, Sententiae A 23").
  5. If the input is a textbook exercise (such as Lingua Latina per se Illustrata or Wheelock's Latin), an invented phrase, or cannot be confidently identified, output the exact string: "Unknown/Common/Unattributed".`;

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }]
            },
            contents: [
              {
                role: "user",
                parts: [{ text: cleanInput }]
              }
            ],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  macronizedLatin: { type: "STRING" },
                  phonetic: { type: "STRING" },
                  latinSpeechScript: { type: "STRING" },
                  translation: { type: "STRING" },
                  parsing: { type: "ARRAY", items: { type: "STRING" } },
                  source: { type: "STRING" }
                },
                required: [
                  "macronizedLatin",
                  "phonetic",
                  "latinSpeechScript",
                  "translation",
                  "parsing",
                  "source"
                ]
              }
            }
          })
        }
      );

      const data = await response.json();
      if (seq !== requestSeqRef.current) return null;

      if (!response.ok) {
        const errMsg = data?.error?.message || `API error (${response.status})`;
        toast(errMsg);
        setLoading(false);
        return null;
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        toast("Empty response from Gemini");
        setLoading(false);
        return null;
      }

      const cleanedJson = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
      const parsed = JSON.parse(cleanedJson);

      const canonicalLatin = parsed.macronizedLatin || cleanInput;
      const speechTarget = (parsed.latinSpeechScript || canonicalLatin).trim();

      setMacronizedText(canonicalLatin);
      setPhonetic(parsed.phonetic || "");
      setLatinSpeechScript(speechTarget);
      setTranslation(parsed.translation || "");
      setParsing(formatParsingBySentence(parsed.parsing, canonicalLatin));
      setSource((parsed.source || "").trim() || "Unknown/Common/Unattributed");
      return speechTarget;
    } catch (err) {
      if (seq === requestSeqRef.current) {
        toast("Request failed: " + (err?.message || "Network error"));
      }
      return null;
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }

  async function handleListen() {
    if (audioState === "playing") {
      stopActiveAudio();
      return;
    }
    if (audioState === "loading") return;

    const cleanIn = inputText.trim();
    if (!cleanIn) return;

    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setShowSettings(true);
      toast("Paste your Gemini API key above first");
      return;
    }

    setAudioState("loading");

    try {
      let speechTarget = latinSpeechScript.trim();
      if (!speechTarget) {
        const analyzedSpeech = await runAnalyze(cleanIn);
        speechTarget = (analyzedSpeech || macronizedText || cleanIn).trim();
      }

      const cacheKey = `${TTS_VOICE_NAME}:${speechTarget}`;
      let blob = audioCacheRef.current.get(cacheKey);

      if (!blob) {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL_NAME}:generateContent?key=${encodeURIComponent(cleanKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [{ text: speechTarget }]
                }
              ],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: TTS_VOICE_NAME }
                  }
                }
              }
            })
          }
        );

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.error?.message || `Audio API error (${response.status})`);
        }

        const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!inlineData?.data) {
          throw new Error("No audio data returned");
        }

        if (inlineData.mimeType?.includes("wav")) {
          const bin = atob(inlineData.data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          blob = new Blob([bytes], { type: "audio/wav" });
        } else {
          blob = pcm16ToWavBlob(inlineData.data, 24000);
        }
        audioCacheRef.current.set(cacheKey, blob);
      }

      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      activeAudioUrlRef.current = url;
      setAudioState("playing");

      audio.onended = () => {
        if (activeAudioRef.current === audio) stopActiveAudio();
      };
      audio.onerror = () => {
        if (activeAudioRef.current === audio) stopActiveAudio();
      };

      await audio.play();
    } catch (err) {
      stopActiveAudio();
      toast("Audio error: " + (err?.message || "Playback failed"));
    }
  }

  function handleInputChange(val) {
    stopActiveAudio();
    setInputText(val);
    setLatinSpeechScript("");
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);

    if (!val.trim()) {
      requestSeqRef.current++;
      setLoading(false);
      setMacronizedText("");
      setPhonetic("");
      setTranslation("");
      setParsing("");
      setSource("");
      return;
    }

    autoTimerRef.current = setTimeout(() => {
      runAnalyze(val);
    }, 700);
  }

  function handleClear() {
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    stopActiveAudio();
    requestSeqRef.current++;
    setLoading(false);
    setInputText("");
    setMacronizedText("");
    setPhonetic("");
    setLatinSpeechScript("");
    setTranslation("");
    setParsing("");
    setSource("");
  }

  function handleNew() {
    handleClear();
    setActiveId(null);
    toast("New entry ready");
  }

  function handleSave() {
    const cleanIn = inputText.trim();
    if (!cleanIn) {
      toast("Enter text first");
      return;
    }
    const now = new Date().toISOString();
    const cleanSource = source.trim() || "Unknown/Common/Unattributed";
    let updatedList;

    if (activeId && entries.some((e) => e.id === activeId)) {
      updatedList = entries.map((e) =>
        e.id === activeId
          ? {
              ...e,
              inputText: cleanIn,
              macronizedText,
              phonetic,
              latinSpeechScript,
              translation,
              parsing,
              source: cleanSource,
              updatedAt: now
            }
          : e
      );
      toast("Updated entry");
    } else {
      const id = "entry-" + Date.now();
      updatedList = [
        {
          id,
          inputText: cleanIn,
          macronizedText,
          phonetic,
          latinSpeechScript,
          translation,
          parsing,
          source: cleanSource,
          updatedAt: now
        },
        ...entries
      ];
      setActiveId(id);
      toast("Saved");
    }
    setEntries(updatedList);
    if (syncUrl.trim() && syncToken.trim()) {
      syncWithCloud("sync", updatedList, null, true);
    }
  }

  function handleLoad(entry) {
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    stopActiveAudio();
    setActiveId(entry.id);
    setInputText(entry.inputText || "");
    setMacronizedText(entry.macronizedText || "");
    setPhonetic(entry.phonetic || "");
    setLatinSpeechScript(entry.latinSpeechScript || "");
    setTranslation(entry.translation || "");
    setParsing(entry.parsing || "");
    setSource(entry.source || "Unknown/Common/Unattributed");
    setDrawerOpen(false);
    toast("Loaded entry");
  }

  function handleDelete(id, e) {
    e.stopPropagation();
    stopActiveAudio();
    const updatedList = entries.filter((item) => item.id !== id);
    setEntries(updatedList);
    if (activeId === id) setActiveId(null);
    toast("Deleted entry");
    if (syncUrl.trim() && syncToken.trim()) {
      syncWithCloud("delete", updatedList, id, true);
    }
  }

  async function handleCopy(text, fieldName) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(fieldName);
      setTimeout(() => setCopiedField(""), 1500);
    } catch {
      toast("Clipboard unavailable");
    }
  }

  const hasText = Boolean(inputText.trim());
  const syncConfigured = Boolean(syncUrl.trim() && syncToken.trim());

  const pal = {
    bg: "#f5f5f7",
    card: "#ffffff",
    sub: "#f0f2f6",
    line: "#e2e5ec",
    fg: "#1d1d1f",
    mut: "#6e6e73",
    acc: "#0071e3",
    accFg: "#ffffff"
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: pal.bg,
        color: pal.fg,
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
        padding: "20px 16px 48px"
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            marginBottom: 16
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 12,
                backgroundColor: "#8b1e1e",
                color: "#f8f3e6",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "Palatino, Georgia, serif",
                fontWeight: 700,
                fontSize: 13,
                letterSpacing: 0.8,
                border: "1px solid " + pal.line
              }}
            >
              SPQR
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Classical Latin Translator</h1>
              <div style={{ fontSize: 13, color: pal.mut }}>
                Automatic Macronization • Phonetics, Translation, Parsing &amp; Source
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              style={{
                padding: "8px 14px",
                borderRadius: 10,
                border: "1px solid " + pal.line,
                backgroundColor: pal.card,
                color: apiKey && syncConfigured ? "#1e7e34" : pal.fg,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer"
              }}
            >
              {apiKey ? (syncConfigured ? "Key & Sync ✓" : "Key ✓ / Sync") : "Setup"}
            </button>
            {syncConfigured && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => syncWithCloud("sync", entries, null, false)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 10,
                  border: "1px solid " + pal.line,
                  backgroundColor: pal.card,
                  color: pal.fg,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: syncing ? "wait" : "pointer"
                }}
              >
                {syncing ? "Syncing..." : "Sync"}
              </button>
            )}
            <button
              type="button"
              onClick={handleNew}
              style={{
                padding: "8px 14px",
                borderRadius: 10,
                border: "1px solid " + pal.line,
                backgroundColor: pal.card,
                color: pal.fg,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer"
              }}
            >
              + New
            </button>
            <button
              type="button"
              onClick={handleSave}
              style={{
                padding: "8px 14px",
                borderRadius: 10,
                border: "none",
                backgroundColor: pal.acc,
                color: pal.accFg,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer"
              }}
            >
              {activeId ? "Update" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              style={{
                padding: "8px 14px",
                borderRadius: 10,
                border: "1px solid " + pal.line,
                backgroundColor: pal.card,
                color: pal.fg,
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer"
              }}
            >
              Saved ({entries.length})
            </button>
          </div>
        </header>

        {showSettings && (
          <div
            style={{
              backgroundColor: pal.card,
              border: "1px solid " + pal.line,
              borderRadius: 14,
              padding: "14px",
              marginBottom: 14,
              display: "flex",
              flexDirection: "column",
              gap: 10
            }}
          >
            <div>
              <label
                htmlFor="gemini-key"
                style={{ display: "block", fontSize: 11, fontWeight: 700, color: pal.mut, marginBottom: 4 }}
              >
                GEMINI API KEY (SHARED ACROSS APPS ON THIS DEVICE)
              </label>
              <input
                id="gemini-key"
                type="password"
                value={apiKey}
                onChange={(e) => handleApiKeyChange(e.target.value)}
                placeholder="Paste AIzaSy... key from 1Password"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  border: "1px solid " + pal.line,
                  borderRadius: 8,
                  padding: "7px 10px",
                  fontSize: 14,
                  backgroundColor: pal.sub,
                  color: pal.fg,
                  outline: "none"
                }}
              />
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <div style={{ flex: "2 1 260px" }}>
                <label
                  htmlFor="sync-url"
                  style={{ display: "block", fontSize: 11, fontWeight: 700, color: pal.mut, marginBottom: 4 }}
                >
                  GOOGLE APPS SCRIPT SYNC URL (OPTIONAL — SYNCS MAC, IPAD &amp; IPHONE)
                </label>
                <input
                  id="sync-url"
                  type="text"
                  value={syncUrl}
                  onChange={(e) => handleSyncUrlChange(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    border: "1px solid " + pal.line,
                    borderRadius: 8,
                    padding: "7px 10px",
                    fontSize: 14,
                    backgroundColor: pal.sub,
                    color: pal.fg,
                    outline: "none"
                  }}
                />
              </div>
              <div style={{ flex: "1 1 160px" }}>
                <label
                  htmlFor="sync-token"
                  style={{ display: "block", fontSize: 11, fontWeight: 700, color: pal.mut, marginBottom: 4 }}
                >
                  SYNC PASSPHRASE
                </label>
                <input
                  id="sync-token"
                  type="password"
                  value={syncToken}
                  onChange={(e) => handleSyncTokenChange(e.target.value)}
                  placeholder="Passphrase"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    border: "1px solid " + pal.line,
                    borderRadius: 8,
                    padding: "7px 10px",
                    fontSize: 14,
                    backgroundColor: pal.sub,
                    color: pal.fg,
                    outline: "none"
                  }}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              {syncConfigured && (
                <button
                  type="button"
                  onClick={() => syncWithCloud("sync", entries, null, false)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 8,
                    border: "none",
                    backgroundColor: pal.acc,
                    color: pal.accFg,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer"
                  }}
                >
                  Sync Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "1px solid " + pal.line,
                  backgroundColor: pal.sub,
                  color: pal.fg,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Done
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div
            style={{
              padding: "8px 14px",
              borderRadius: 10,
              backgroundColor: pal.sub,
              border: "1px solid " + pal.line,
              marginBottom: 12,
              fontSize: 13,
              color: pal.acc,
              fontWeight: 500
            }}
          >
            {statusMsg}
          </div>
        )}

        {/* 1. Latin Input Box */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>
              INPUT (LATIN WITHOUT MACRONS)
            </span>
            <button
              type="button"
              onClick={handleClear}
              style={{
                padding: "4px 10px",
                borderRadius: 8,
                border: "1px solid " + pal.line,
                backgroundColor: pal.sub,
                color: pal.fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              Clear
            </button>
          </div>
          <textarea
            value={inputText}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoFocus
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
                runAnalyze(inputText);
              }
            }}
            rows={4}
            placeholder="Enter Classical Latin text (e.g., Gallia est omnis divisa in partes tres)..."
            style={{
              width: "100%",
              resize: "vertical",
              border: "none",
              outline: "none",
              backgroundColor: "transparent",
              color: pal.fg,
              fontSize: 18,
              lineHeight: 1.65,
              fontFamily: "Palatino, Georgia, serif"
            }}
          />
        </section>

        {/* 2. Latin with Macrons */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              marginBottom: 8
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>LATIN WITH MACRONS</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
                  runAnalyze(inputText);
                }}
                style={{
                  padding: "4px 10px",
                  borderRadius: 8,
                  border: "none",
                  backgroundColor: loading ? pal.mut : pal.acc,
                  color: pal.accFg,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: loading ? "wait" : "pointer"
                }}
              >
                {loading ? "Analyzing..." : "Translate & Parse"}
              </button>
              <button
                type="button"
                disabled={!hasText || audioState === "loading"}
                onClick={handleListen}
                style={{
                  padding: "4px 10px",
                  borderRadius: 8,
                  border: "1px solid " + pal.line,
                  backgroundColor: pal.sub,
                  color: pal.fg,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: !hasText || audioState === "loading" ? "not-allowed" : "pointer",
                  opacity: !hasText ? 0.55 : 1
                }}
              >
                {audioState === "loading" ? "Loading..." : audioState === "playing" ? "Stop" : "Listen"}
              </button>
              <button
                type="button"
                onClick={() => handleCopy(macronizedText, "macronized")}
                style={{
                  padding: "4px 10px",
                  borderRadius: 8,
                  border: "1px solid " + pal.line,
                  backgroundColor: pal.sub,
                  color: pal.fg,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                {copiedField === "macronized" ? "Copied!" : "Copy"}
              </button>
            </div>
          </div>
          <div
            style={{
              minHeight: 46,
              fontSize: 20,
              lineHeight: 1.65,
              fontFamily: "Palatino, Georgia, serif",
              color: pal.fg,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word"
            }}
          >
            {macronizedText || (
              <span style={{ color: pal.mut, fontSize: 14, fontFamily: "inherit" }}>
                Macronized Latin appears here automatically...
              </span>
            )}
          </div>
        </section>

        {/* 3. English Phonetic Equivalent */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>
              ENGLISH PHONETIC EQUIVALENT
            </span>
            <button
              type="button"
              onClick={() => handleCopy(phonetic, "phonetic")}
              style={{
                padding: "4px 10px",
                borderRadius: 8,
                border: "1px solid " + pal.line,
                backgroundColor: pal.sub,
                color: pal.fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {copiedField === "phonetic" ? "Copied!" : "Copy"}
            </button>
          </div>
          <div
            style={{
              minHeight: 38,
              fontSize: 16,
              lineHeight: 1.6,
              color: pal.fg,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word"
            }}
          >
            {phonetic || (
              <span style={{ color: pal.mut, fontSize: 14 }}>
                Restored Classical Latin phonetic pronunciation appears here...
              </span>
            )}
          </div>
        </section>

        {/* 4. English Translation */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>ENGLISH TRANSLATION</span>
            <button
              type="button"
              onClick={() => handleCopy(translation, "translation")}
              style={{
                padding: "4px 10px",
                borderRadius: 8,
                border: "1px solid " + pal.line,
                backgroundColor: pal.sub,
                color: pal.fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {copiedField === "translation" ? "Copied!" : "Copy"}
            </button>
          </div>
          <div
            style={{
              minHeight: 38,
              fontSize: 16,
              lineHeight: 1.6,
              color: pal.fg,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word"
            }}
          >
            {translation || (
              <span style={{ color: pal.mut, fontSize: 14 }}>
                English translation appears here...
              </span>
            )}
          </div>
        </section>

        {/* 5. Simple Parsing */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>
              SIMPLE PARSING (WORD-BY-WORD)
            </span>
            <button
              type="button"
              onClick={() => handleCopy(parsing, "parsing")}
              style={{
                padding: "4px 10px",
                borderRadius: 8,
                border: "1px solid " + pal.line,
                backgroundColor: pal.sub,
                color: pal.fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {copiedField === "parsing" ? "Copied!" : "Copy"}
            </button>
          </div>
          <div
            style={{
              minHeight: 54,
              fontSize: 15,
              lineHeight: 1.75,
              color: pal.fg,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word"
            }}
          >
            {parsing || (
              <span style={{ color: pal.mut, fontSize: 14 }}>
                Word-by-word morphological parsing appears here...
              </span>
            )}
          </div>
        </section>

        {/* 6. Source (Editable) */}
        <section
          style={{
            backgroundColor: pal.card,
            border: "1px solid " + pal.line,
            borderRadius: 16,
            padding: 16
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8
            }}
          >
            <label htmlFor="source-field" style={{ fontSize: 12, fontWeight: 700, color: pal.mut }}>
              SOURCE
            </label>
            <button
              type="button"
              onClick={() => handleCopy(source, "source")}
              style={{
                padding: "4px 10px",
                borderRadius: 8,
                border: "1px solid " + pal.line,
                backgroundColor: pal.sub,
                color: pal.fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {copiedField === "source" ? "Copied!" : "Copy"}
            </button>
          </div>
          <input
            id="source-field"
            type="text"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Unknown/Common/Unattributed"
            style={{
              width: "100%",
              boxSizing: "border-box",
              border: "1px solid " + pal.line,
              borderRadius: 8,
              padding: "8px 10px",
              fontSize: 15,
              backgroundColor: pal.sub,
              color: pal.fg,
              outline: "none"
            }}
          />
        </section>

        {/* Saved Entries Drawer */}
        {drawerOpen && (
          <div
            onClick={() => setDrawerOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0,0,0,0.45)",
              display: "flex",
              justifyContent: "flex-end",
              zIndex: 50
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: 420,
                height: "100%",
                backgroundColor: pal.card,
                color: pal.fg,
                padding: 20,
                overflowY: "auto",
                borderLeft: "1px solid " + pal.line
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16
                }}
              >
                <h2 style={{ margin: 0, fontSize: 18 }}>Saved Entries ({entries.length})</h2>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 8,
                    border: "1px solid " + pal.line,
                    backgroundColor: pal.sub,
                    color: pal.fg,
                    cursor: "pointer"
                  }}
                >
                  Close
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    onClick={() => handleLoad(entry)}
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: "1px solid " + (entry.id === activeId ? pal.acc : pal.line),
                      backgroundColor: pal.sub,
                      cursor: "pointer"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong
                        style={{
                          fontSize: 16,
                          fontFamily: "Palatino, Georgia, serif"
                        }}
                      >
                        {entry.macronizedText || entry.inputText}
                      </strong>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(entry.id, e)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#e04848",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    {entry.translation && (
                      <div style={{ marginTop: 4, fontSize: 13, color: pal.mut }}>{entry.translation}</div>
                    )}
                    {entry.source && (
                      <div style={{ marginTop: 4, fontSize: 12, color: pal.mut }}>
                        Source: {entry.source}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
