#!/usr/bin/env node
/* รวมคำทักษะ/หมวดงานที่แอปใช้จริง → data/app_vocab.json (ให้ 04_embed_skills.py ฝังเวกเตอร์ครบ) */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const M1 = require(path.join(ROOT, "js/modules/m1-matching.js"));
const { getDb } = require(path.join(ROOT, "server/db"));

const terms = new Set([...M1.skillOptions, ...M1.JOB_CATEGORIES]);
const add = t => String(t || "").split(/[,，]/).map(s => s.trim()).filter(Boolean).forEach(s => terms.add(s));
const db = getDb();
db.prepare("SELECT skills, interests_json FROM students").all().forEach(r => { add(r.skills); JSON.parse(r.interests_json || "[]").forEach(add); });
db.prepare("SELECT skills, required_skills, category FROM jobs").all().forEach(r => { add(r.skills); add(r.required_skills); add(r.category); });

fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "data/app_vocab.json"), JSON.stringify([...terms]));
console.log(`app vocab: ${terms.size} terms → tools/ml/data/app_vocab.json`);
