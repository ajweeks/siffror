"""Speaker diarization for debates: pyannote, which (unlike the 4-speaker Sortformer used for
two-person recordings) handles a party-leader debate's ten voices.

  python diarize.py <work dir> [--speakers N | --min-speakers A --max-speakers B]

Reads work/<name>.wav, writes work/<name>.diar.json as [[start, end, label], ...], the format
step3_merge.py reads. Skips files already done. Needs HF_TOKEN, with the model's terms accepted on
huggingface.co (PYANNOTE_MODEL, default pyannote/speaker-diarization-community-1).
"""
import argparse, glob, json, os, sys, time

ap = argparse.ArgumentParser()
ap.add_argument("work")
ap.add_argument("--speakers", type=int)
ap.add_argument("--min-speakers", type=int)
ap.add_argument("--max-speakers", type=int)
a = ap.parse_args()

todo = [w for w in sorted(glob.glob(os.path.join(a.work, "*.wav"))) if not os.path.exists(w[:-4] + ".diar.json")]
if not todo:
    print("Diarization: all done"); sys.exit()

import torch
from pyannote.audio import Pipeline

token = os.environ.get("HF_TOKEN")
if not token:
    sys.exit("HF_TOKEN is not set (and the model's terms must be accepted on huggingface.co).")
pipe = Pipeline.from_pretrained(os.environ.get("PYANNOTE_MODEL", "pyannote/speaker-diarization-community-1"), token=token)
pipe.to(torch.device("cuda" if torch.cuda.is_available() else "cpu"))

hints = {k: v for k, v in {"num_speakers": a.speakers, "min_speakers": a.min_speakers, "max_speakers": a.max_speakers}.items() if v}
for n, wav in enumerate(todo, 1):
    t0 = time.time()
    out = pipe(wav, **hints)
    ann = getattr(out, "speaker_diarization", out)  # pyannote 4 returns a wrapper, 3.x the annotation
    turns = [(float(seg.start), float(seg.end), str(label)) for seg, _, label in ann.itertracks(yield_label=True)]
    tmp = wav[:-4] + ".diar.json.tmp"
    json.dump(turns, open(tmp, "w"))
    os.replace(tmp, tmp[:-4])
    print(f"Diar [{n}/{len(todo)}] {os.path.basename(wav)}: {len({t[2] for t in turns})} speakers, {time.time()-t0:.0f}s", flush=True)
