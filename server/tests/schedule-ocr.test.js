const test = require("node:test");
const assert = require("node:assert/strict");
const { parseClassInfoHtml } = require("../services/reg-lookup");
const { extractCourseRefs } = require("../services/schedule-ocr");

// ตัดมาจากผลค้นหาจริงของ reg4.nu.ac.th/registrar/class_info_1.asp (รหัส 254361, 2569/2)
const REG_ROW = `<TR VALIGN=TOP><TD WIDTH=30></TD><TD BGCOLOR=#F0F0F5><FONT SIZE=1>&nbsp;<A HREF=class_info_3.asp?x=1>254361 - 4</A>&nbsp;</TD><TD BGCOLOR=#F0F0F5><FONT SIZE=1>Artificial Intelligence<br><FONT SIZE=1 color=#505070>( CS3)</TD><TD NOWRAP BGCOLOR=#F0F0F5><FONT SIZE=1>&nbsp;3 (2-2-5)</TD><TD NOWRAP BGCOLOR=#F0F0F5><FONT SIZE=1><B><FONT face=tahoma size=1 COLOR=#5080E0>TH</FONT></B><FONT face=tahoma size=1  COLOR=#808080>10:00-11:50 <U>SC2-307</U><BR><B><FONT face=tahoma size=1 COLOR=#5080E0>FR</FONT></B><FONT face=tahoma size=1  COLOR=#808080>13:00-14:50 <U>SC1-212</U></TD><TD ALIGN=RIGHT BGCOLOR=#F0F0F5><FONT SIZE=1>1 (65/13)&nbsp;</TD><TD></TD></TR>`;

test("REG lookup: parses course, section and meetings from class_info HTML", () => {
  const [c] = parseClassInfoHtml(REG_ROW);
  assert.equal(c.code, "254361");
  assert.equal(c.name, "Artificial Intelligence");
  assert.equal(c.section, "1");
  assert.deepEqual(c.meetings, [
    { day: "พฤหัสบดี", start: "10:00", end: "11:50", room: "SC2-307" },
    { day: "ศุกร์", start: "13:00", end: "14:50", room: "SC1-212" }
  ]);
});

test("Schedule OCR: extracts course codes, typed sections and (credit) section, room pairs", () => {
  const refs = extractCourseRefs("<td>254351-3 (3) 1, SC2-414 SC 2</td> 254361 กลุ่ม 2\n254487 sec 1 (C) 11 ม.ค. 2570");
  assert.deepEqual([...refs.codes], [["254351", null], ["254361", "2"], ["254487", "1"]]);
  assert.deepEqual(refs.pairs, [{ section: "1", room: "2-414" }]);
  assert.ok(refs.rooms.has("2-414"));
});
