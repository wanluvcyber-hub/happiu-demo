#!/usr/bin/env python3
"""
04_embed_skills.py — แปลงคำทักษะ/หมวดงานทุกคำเป็นเวกเตอร์ความหมาย (ไม่ต้องเทรน)

  tools/ml/.venv/bin/python tools/ml/04_embed_skills.py

อ่านทักษะจาก data/students.json + data/jobs.json แล้วเขียน
models/skill_embeddings.json = {"model": ..., "dim": ..., "vectors": {"คำ": [..normalized..]}}
Node.js ใช้ไฟล์นี้หา cosine similarity ได้เลย (dot product เพราะ normalize แล้ว)
"""
import json
import re
from pathlib import Path

from sentence_transformers import SentenceTransformer

BASE = Path(__file__).resolve().parent
# เทียบแล้ว (คู่คำพ้องทักษะไทย 8 คู่ vs คู่ไม่เกี่ยวกัน 6 คู่):
#   paraphrase-multilingual-MiniLM: CapCut~จัดสต็อก 0.70 > CapCut~ตัดต่อวิดีโอ 0.58 (แย่)
#   multilingual-e5-small: คู่พ้อง 0.84 vs คู่มั่ว 0.80 (แยกไม่ออก)
#   bge-m3: คู่พ้อง 0.57 vs คู่มั่ว 0.42 (แยกได้ดีสุด) → ใช้ตัวนี้
MODEL_NAME = "BAAI/bge-m3"


def split_skills(text):
    return [s.strip() for s in re.split(r"[,，]", text or "") if s.strip()]


def main():
    students = json.loads((BASE / "data/students.json").read_text("utf8"))["students"]
    jobs = json.loads((BASE / "data/jobs.json").read_text("utf8"))["jobs"]
    terms = set()
    for s in students:
        terms.update(split_skills(s["skills"]))
        terms.update(s["interests"])
    for j in jobs:
        terms.update(split_skills(j["skills"]))
        terms.update(split_skills(j["requiredSkills"]))
        terms.add(j["category"])
    # ทักษะทั้งหมดที่แอปให้เลือก + หมวดงาน → นิสิตจริงที่ใช้แอปจะมีเวกเตอร์ครบ
    vocab = BASE / "data/app_vocab.json"
    if vocab.exists():
        terms.update(json.loads(vocab.read_text("utf8")))
    terms = sorted(t for t in terms if t)

    model = SentenceTransformer(MODEL_NAME, device="cpu")
    vecs = model.encode(terms, normalize_embeddings=True, batch_size=64, show_progress_bar=False)
    out = {
        "model": MODEL_NAME,
        "dim": int(vecs.shape[1]),
        "vectors": {t: [round(float(x), 5) for x in v] for t, v in zip(terms, vecs)},
    }
    (BASE / "models").mkdir(exist_ok=True)
    path = BASE / "models/skill_embeddings.json"
    path.write_text(json.dumps(out, ensure_ascii=False), "utf8")
    print(f"embedded {len(terms)} terms (dim {out['dim']}) → {path.relative_to(BASE.parent.parent)}")

    # ตัวอย่างตรวจด้วยตา: คำพ้องควรใกล้กัน
    idx = {t: i for i, t in enumerate(terms)}
    for a, b in [("ตัดต่อ CapCut", "ตัดต่อวิดีโอ"), ("บาริสต้า", "เตรียมวัตถุดิบ"), ("แคชเชียร์", "บริการลูกค้า"),
                 ("Google Sheets", "สเปรดชีต"), ("ติวคณิต", "สอนเด็ก"), ("ตัดต่อ CapCut", "จัดสต็อก")]:
        if a in idx and b in idx:
            print(f"  sim({a}, {b}) = {float(vecs[idx[a]] @ vecs[idx[b]]):.3f}")


if __name__ == "__main__":
    main()
