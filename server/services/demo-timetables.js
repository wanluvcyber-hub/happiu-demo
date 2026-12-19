// Demo timetables: sample "timetable images" the user can pick instead of uploading a photo.
// The same data draws the pictures (tools/make-demo-timetables.js) and fills the student's
// schedule (POST /api/schedule/ai-parse with { demoId }), so image and result always match.
const DEMO_TIMETABLES = [
  {
    id: "eng-y2",
    title: "วิศวกรรมคอมพิวเตอร์ ปี 2",
    subtitle: "ภาคเรียนที่ 1 · 6 วิชา",
    image: "img/demo-timetables/eng-y2.svg",
    classes: [
      { day: "จันทร์", start: "09:00", end: "12:00", course: "โครงสร้างข้อมูลและอัลกอริทึม", code: "CPE211", room: "EN 3201" },
      { day: "จันทร์", start: "13:00", end: "15:00", course: "คณิตศาสตร์วิศวกรรม 2", code: "MTH212", room: "SC 2101" },
      { day: "อังคาร", start: "10:00", end: "12:00", course: "ระบบปฏิบัติการ", code: "CPE221", room: "EN 3305" },
      { day: "พุธ", start: "13:00", end: "16:00", course: "ปฏิบัติการฐานข้อมูล", code: "CPE232", room: "LAB 4" },
      { day: "พฤหัสบดี", start: "09:00", end: "11:00", course: "ฟิสิกส์วิศวกรรม", code: "PHY201", room: "SC 1102" },
      { day: "ศุกร์", start: "13:00", end: "15:00", course: "ภาษาอังกฤษเพื่อการสื่อสาร", code: "ENG202", room: "HM 205" }
    ]
  },
  {
    id: "biz-y1",
    title: "บริหารธุรกิจ ปี 1",
    subtitle: "ภาคเรียนที่ 1 · 5 วิชา",
    image: "img/demo-timetables/biz-y1.svg",
    classes: [
      { day: "จันทร์", start: "08:00", end: "10:00", course: "หลักการจัดการ", code: "BUS101", room: "BA 1201" },
      { day: "อังคาร", start: "13:00", end: "16:00", course: "การบัญชีเบื้องต้น", code: "ACC101", room: "BA 2104" },
      { day: "พุธ", start: "09:00", end: "11:00", course: "เศรษฐศาสตร์จุลภาค", code: "ECO101", room: "BA 1105" },
      { day: "พฤหัสบดี", start: "13:00", end: "15:00", course: "ภาษาอังกฤษพื้นฐาน", code: "ENG101", room: "HM 301" },
      { day: "ศุกร์", start: "09:00", end: "12:00", course: "การตลาดเบื้องต้น", code: "MKT101", room: "BA 2202" }
    ]
  },
  {
    id: "comm-y3",
    title: "นิเทศศาสตร์ ปี 3",
    subtitle: "ภาคเรียนที่ 1 · 6 วิชา",
    image: "img/demo-timetables/comm-y3.svg",
    classes: [
      { day: "จันทร์", start: "10:00", end: "12:00", course: "การผลิตสื่อวิดีโอ", code: "COM301", room: "CM Studio" },
      { day: "อังคาร", start: "09:00", end: "11:00", course: "การเขียนบทและสคริปต์", code: "COM312", room: "CM 204" },
      { day: "อังคาร", start: "13:00", end: "16:00", course: "ปฏิบัติการตัดต่อ", code: "COM315", room: "CM Lab 2" },
      { day: "พุธ", start: "10:00", end: "12:00", course: "การประชาสัมพันธ์", code: "COM321", room: "CM 102" },
      { day: "พฤหัสบดี", start: "13:00", end: "15:00", course: "การถ่ายภาพเพื่อสื่อสาร", code: "COM305", room: "CM 301" },
      { day: "ศุกร์", start: "09:00", end: "11:00", course: "จริยธรรมสื่อ", code: "COM330", room: "HM 108" }
    ]
  }
];

const getDemoTimetable = id => DEMO_TIMETABLES.find(t => t.id === id) || null;

module.exports = { DEMO_TIMETABLES, getDemoTimetable };
