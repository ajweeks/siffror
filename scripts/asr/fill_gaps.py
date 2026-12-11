"""Second ASR pass: transcribe again every stretch where pyannote hears speech but Whisper wrote no words.

  python fill_gaps.py <work dir> [model]

faster-whisper sometimes drops a whole window (on a party-leader debate: the Speaker's announcement
and the first 20 seconds of a reply). In a fact check a missing sentence is worse than a misheard one,
so each such stretch is cut out and transcribed on its own, without the VAD filter, and its words are
put back in place. Reads and rewrites work/<name>.words.json; needs work/<name>.wav and .diar.json.
Runs in the faster-whisper venv. Stretches it still can't read are listed, so they can be checked by ear.
"""
import glob, json, os, sys

MIN_GAP = 1.5   # seconds of speech without a word before we look again
PAD = 0.3

work = sys.argv[1]
model_name = sys.argv[2] if len(sys.argv) > 2 else "KBLab/kb-whisper-large"


def speech(diar):
    """Diarized turns merged across speakers into plain speech intervals."""
    out = []
    for s, e, _ in sorted(diar):
        if out and s <= out[-1][1] + 0.5:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out


def holes(words, intervals):
    """Parts of the speech intervals at least MIN_GAP long with no word in them."""
    found = []
    for s, e in intervals:
        inside = sorted((w["s"], w["e"]) for w in words if w["e"] > s and w["s"] < e)
        t = s
        for ws, we in inside + [(e, e)]:
            if ws - t >= MIN_GAP:
                found.append((t, ws))
            t = max(t, we)
    return found


model = None
for wf in sorted(glob.glob(os.path.join(work, "*.words.json"))):
    name = os.path.basename(wf)[: -len(".words.json")]
    df, wav = os.path.join(work, name + ".diar.json"), os.path.join(work, name + ".wav")
    if not (os.path.exists(df) and os.path.exists(wav)):
        continue
    words = json.load(open(wf))
    gaps = holes(words, speech(json.load(open(df))))
    if not gaps:
        print(f"Gaps {name}: none")
        continue
    if model is None:
        from faster_whisper import WhisperModel
        from faster_whisper.audio import decode_audio
        model = WhisperModel(model_name, device="cuda", compute_type="int8_float16")
    audio = decode_audio(wav, sampling_rate=16000)
    added, unread = 0, []
    for s, e in gaps:
        a, b = max(0.0, s - PAD), e + PAD
        segs, _ = model.transcribe(audio[int(a * 16000): int(b * 16000)], language="sv", beam_size=5,
                                   word_timestamps=True, condition_on_previous_text=False, vad_filter=False)
        # keep only what lies between the words already read on either side, so no word comes twice
        lo = max([w["e"] for w in words if w["e"] <= s + 0.05], default=0.0)
        hi = min([w["s"] for w in words if w["s"] >= e - 0.05], default=float("inf"))
        new = [{"w": w.word, "s": round(a + w.start, 2), "e": round(a + w.end, 2), "p": round(w.probability, 3)}
               for seg in segs for w in seg.words if a + w.start >= lo - 0.05 and a + w.end <= hi + 0.05]
        key = lambda w: w["w"].strip(" .,!?").lower()
        before = [w for w in words if w["e"] <= lo + 0.01][-1:]
        after = [w for w in words if w["s"] >= hi - 0.01][:1]
        while new and after and key(new[-1]) == key(after[0]):
            new.pop()
        while new and before and key(new[0]) == key(before[-1]):
            new.pop(0)
        if new:
            words += new
            added += len(new)
        elif e - s >= 3:
            unread.append(f"{s:.0f}-{e:.0f}s")
    words.sort(key=lambda w: w["s"])
    tmp = wf + ".tmp"
    json.dump(words, open(tmp, "w"), ensure_ascii=False)
    os.replace(tmp, wf)
    print(f"Gaps {name}: {len(gaps)} looked at again, {added} words added"
          + (f"; still unread: {', '.join(unread)}" if unread else ""), flush=True)
