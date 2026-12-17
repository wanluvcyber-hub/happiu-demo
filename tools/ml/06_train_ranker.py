#!/usr/bin/env python3
"""
06_train_ranker.py — เทรนโมเดลจัดอันดับงาน และเทียบกับสูตรเดิม (m1-matching.js)

  tools/ml/.venv/bin/python tools/ml/06_train_ranker.py

แบ่งข้อมูลตาม "นิสิต" 70/15/15 → ชุดทดสอบเป็นนิสิตที่โมเดลไม่เคยเห็น
โมเดล:
  1) Logistic Regression  (ทำนาย relevance>=2, export เป็นน้ำหนักให้ JS คำนวณเองได้)
  2) LightGBM LambdaRank  (Learning-to-Rank, early stopping บน NDCG@5 ของชุด validation)
ผลลัพธ์: models/ranker_lgbm.txt, models/ranker_lgbm.json, models/ranker_logreg.json,
         artifacts/eval_report.json
"""
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

BASE = Path(__file__).resolve().parent
SEED = 42
ID_COLS = ["student_id", "job_id", "relevance", "applied", "m1_score"]


def split_students(df):
    ids = np.array(sorted(df.student_id.unique()))
    rng = np.random.default_rng(SEED)
    rng.shuffle(ids)
    n = len(ids)
    tr, va = ids[: int(0.7 * n)], ids[int(0.7 * n): int(0.85 * n)]
    te = ids[int(0.85 * n):]
    return [df[df.student_id.isin(s)].sort_values(["student_id", "job_id"]).reset_index(drop=True) for s in (tr, va, te)]


def rank_metrics(df, score_col, k=5):
    """เฉลี่ยต่อนิสิต เฉพาะคนที่มีงานเหมาะจริงอย่างน้อย 1 งาน"""
    ndcg5, ndcg10, hit3, mrr = [], [], [], []
    rng = np.random.default_rng(0)
    for _, g in df.groupby("student_id"):
        rel = g.relevance.to_numpy()
        if rel.max() == 0:
            continue
        # สุ่มลำดับก่อน แล้ว sort แบบ stable → ค่าเท่ากันไม่ได้เปรียบจากลำดับไฟล์
        perm = rng.permutation(len(g))
        s = g[score_col].to_numpy()[perm]
        r = rel[perm][np.argsort(-s, kind="stable")]
        gains = 2.0 ** r - 1
        ideal = np.sort(2.0 ** rel - 1)[::-1]
        disc = 1 / np.log2(np.arange(2, len(r) + 2))
        ndcg5.append((gains[:5] * disc[:5]).sum() / (ideal[:5] * disc[:5]).sum())
        ndcg10.append((gains[:10] * disc[:10]).sum() / (ideal[:10] * disc[:10]).sum())
        good = np.where(r >= 2)[0]
        if len(good):
            hit3.append(float(good[0] < 3))
            mrr.append(1 / (good[0] + 1))
    return {"NDCG@5": float(np.mean(ndcg5)), "NDCG@10": float(np.mean(ndcg10)),
            "Hit@3": float(np.mean(hit3)), "MRR": float(np.mean(mrr)), "students": len(ndcg5)}


def main():
    df = pd.read_csv(BASE / "data/features.csv")
    feats = [c for c in df.columns if c not in ID_COLS]
    train, val, test = split_students(df)
    print(f"rows train/val/test = {len(train)}/{len(val)}/{len(test)}  features = {len(feats)}")

    # ---------- 1) Logistic Regression ----------
    scaler = StandardScaler().fit(train[feats])
    logreg = LogisticRegression(max_iter=2000, C=1.0, class_weight="balanced")
    logreg.fit(scaler.transform(train[feats]), (train.relevance >= 2).astype(int))
    for d in (val, test):
        d["score_logreg"] = logreg.decision_function(scaler.transform(d[feats]))

    # ---------- 2) LightGBM LambdaRank ----------
    grp = lambda d: d.groupby("student_id", sort=True).size().to_numpy()
    ranker = lgb.LGBMRanker(
        objective="lambdarank", n_estimators=600, learning_rate=0.05, num_leaves=31,
        min_child_samples=40, subsample=0.8, subsample_freq=1, colsample_bytree=0.8,
        lambdarank_truncation_level=10, random_state=SEED, verbose=-1)
    ranker.fit(train[feats], train.relevance, group=grp(train),
               eval_set=[(val[feats], val.relevance)], eval_group=[grp(val)], eval_at=[5],
               callbacks=[lgb.early_stopping(50, verbose=False)])
    for d in (val, test):
        d["score_lgbm"] = ranker.predict(d[feats], num_iteration=ranker.best_iteration_)

    # ---------- baselines ----------
    for d in (val, test):
        d["score_m1"] = d.m1_score            # สูตรเดิมตามที่แอปแสดงจริง (ไม่เข้าเงื่อนไข = -1)
        d["score_m1_hyp"] = d.m1_hypothetical  # สูตรเดิมแบบไม่ตัดงานที่ไม่ผ่านเงื่อนไข
        d["score_random"] = np.random.default_rng(1).random(len(d))

    systems = {"random": "score_random", "m1_app (สูตรเดิมในแอป)": "score_m1",
               "m1_raw (สูตรเดิมไม่ตัดเงื่อนไข)": "score_m1_hyp",
               "logistic_regression": "score_logreg", "lightgbm_lambdarank": "score_lgbm"}
    report = {"split": {"train_students": int(train.student_id.nunique()), "val_students": int(val.student_id.nunique()),
                        "test_students": int(test.student_id.nunique())},
              "lgbm_best_iteration": int(ranker.best_iteration_ or 0),
              "val": {k: rank_metrics(val, v) for k, v in systems.items()},
              "test": {k: rank_metrics(test, v) for k, v in systems.items()}}

    imp = ranker.booster_.feature_importance(importance_type="gain")
    report["lgbm_feature_importance_gain"] = dict(sorted(
        {f: round(float(g) / imp.sum(), 4) for f, g in zip(feats, imp)}.items(), key=lambda x: -x[1]))
    report["logreg_coef"] = dict(sorted({f: round(float(c), 4) for f, c in zip(feats, logreg.coef_[0])}.items(),
                                        key=lambda x: -abs(x[1])))

    # ---------- export ----------
    (BASE / "models").mkdir(exist_ok=True)
    (BASE / "artifacts").mkdir(exist_ok=True)
    ranker.booster_.save_model(str(BASE / "models/ranker_lgbm.txt"), num_iteration=ranker.best_iteration_)
    (BASE / "models/ranker_lgbm.json").write_text(json.dumps(
        ranker.booster_.dump_model(num_iteration=ranker.best_iteration_), ensure_ascii=False), "utf8")
    (BASE / "models/ranker_logreg.json").write_text(json.dumps({
        "features": feats, "mean": scaler.mean_.round(6).tolist(), "scale": scaler.scale_.round(6).tolist(),
        "coef": logreg.coef_[0].round(6).tolist(), "intercept": float(logreg.intercept_[0])}, ensure_ascii=False, indent=1), "utf8")
    (BASE / "artifacts/eval_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf8")

    print(f"\nTEST (นิสิตที่ไม่เคยเห็น {report['split']['test_students']} คน)")
    print(f"{'system':36s} NDCG@5  NDCG@10  Hit@3   MRR")
    for k, m in report["test"].items():
        print(f"{k:36s} {m['NDCG@5']:.3f}   {m['NDCG@10']:.3f}    {m['Hit@3']:.3f}  {m['MRR']:.3f}")
    print("\nTop features (LightGBM gain):")
    for f, g in list(report["lgbm_feature_importance_gain"].items())[:10]:
        print(f"  {f:22s} {g:.3f}")


if __name__ == "__main__":
    main()
