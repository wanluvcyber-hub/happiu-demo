#!/usr/bin/env python3
"""
07_calibrate.py — แปลงคะแนนดิบของ LightGBM เป็น % "โอกาสที่งานนี้เหมาะกับคุณ"

  tools/ml/.venv/bin/python tools/ml/07_calibrate.py

ใช้ Isotonic Regression บนชุด validation: คะแนนดิบ → P(relevance >= 2)
แล้ว export จุดหักของเส้นเป็น models/ranker_calibration.json
(server แปลงค่าด้วยการ interpolate เส้นตรงระหว่างจุด เหมือน IsotonicRegression.predict)
"""
import importlib.util
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression

BASE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("train", BASE / "06_train_ranker.py")
train_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(train_mod)


def main():
    df = pd.read_csv(BASE / "data/features.csv")
    _, val, test = train_mod.split_students(df)
    booster = lgb.Booster(model_file=str(BASE / "models/ranker_lgbm.txt"))
    feats = booster.feature_name()
    val_s, test_s = booster.predict(val[feats]), booster.predict(test[feats])

    iso = IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(val_s, val.relevance >= 2)
    out = {"target": "P(relevance >= 2)", "x": [round(float(v), 6) for v in iso.X_thresholds_],
           "y": [round(float(v), 6) for v in iso.y_thresholds_]}
    (BASE / "models/ranker_calibration.json").write_text(json.dumps(out, indent=1), "utf8")

    # ตรวจบนชุด test: ช่วง % ที่ทำนาย vs สัดส่วนที่เหมาะจริง
    p = iso.predict(test_s)
    y = (test.relevance >= 2).to_numpy()
    print(f"calibration points: {len(out['x'])} → tools/ml/models/ranker_calibration.json")
    print("TEST  predicted%   actual%   n")
    for lo, hi in [(0, .1), (.1, .3), (.3, .5), (.5, .7), (.7, .9), (.9, 1.01)]:
        m = (p >= lo) & (p < hi)
        if m.sum():
            print(f"  {int(lo*100):3d}-{min(100, int(hi*100)):3d}%    {p[m].mean()*100:5.1f}    {y[m].mean()*100:5.1f}   {m.sum()}")


if __name__ == "__main__":
    main()
