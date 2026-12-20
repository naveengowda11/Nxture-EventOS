const express = require("express");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const sqlite3 = require("sqlite3").verbose();
const nodemailer = require("nodemailer");
const multer = require("multer");
const crypto = require("crypto");
const QRCode = require("qrcode");
const PDFDocument = require("pdfkit");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === "production" ? null : "change-this-secret-before-deployment");
if (!JWT_SECRET) throw new Error("JWT_SECRET must be configured in production.");
const frontendRoot = path.resolve(__dirname, "..");
const uploadRoot = process.env.UPLOAD_DIR || path.join(frontendRoot, "uploads");
const eventUploadDir = path.join(uploadRoot, "events");
const paymentUploadDir = path.join(uploadRoot, "payments");
const certificateDir = path.join(uploadRoot, "certificates");
[eventUploadDir, paymentUploadDir, certificateDir].forEach(dir => fs.mkdirSync(dir, { recursive: true }));
const databasePath = process.env.DB_PATH || path.join(__dirname, "nxture.db");
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
const db = new sqlite3.Database(databasePath);
const COLLEGE_NAME = "ATME College of Engineering";
const OTP_MINUTES = 5;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(uploadRoot));
app.use(express.static(frontendRoot));

const run = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function (e) { e ? reject(e) : resolve({ id: this.lastID, changes: this.changes }); }));
const get = (sql, params = []) => new Promise((resolve, reject) => db.get(sql, params, (e, row) => e ? reject(e) : resolve(row)));
const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (e, rows) => e ? reject(e) : resolve(rows)));

function sameCollege(a,b){const norm=v=>String(v||'').toLowerCase().replace(/\b(college|of|engineering|mysore|mysuru)\b/g,' ').replace(/[^a-z0-9]/g,'');return !!norm(a)&&norm(a)===norm(b);}
function createToken(user) { return jwt.sign({ id: user.id, role: user.role, college: user.college }, JWT_SECRET, { expiresIn: "7d" }); }
function studentEmailValid(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(email); }
function facultyEmailValid(email) { return /^[^\s@]+@atme\.edu\.in$/i.test(email); }
function collegeEmailValid(email, role) { return role === "student" ? studentEmailValid(email) : role === "faculty" ? facultyEmailValid(email) : false; }
function generateOtp() { return String(Math.floor(100000 + Math.random() * 900000)); }
function otpHash(otp) { return bcrypt.hashSync(otp, 10); }
function otpHtml(otp, role) { const who = role === "faculty" ? "Faculty" : "Student"; return `<div style="font-family:Arial,sans-serif;background:#f4f7f6;padding:32px"><div style="max-width:560px;margin:auto;background:white;border-radius:18px;padding:32px;border:1px solid #e5ebe8"><h2 style="color:#153d35">NXTURE Campus Event OS</h2><p>${who} email verification</p><div style="margin:24px 0;padding:18px;text-align:center;background:#eef7f4;border-radius:12px;font-size:32px;font-weight:800;letter-spacing:8px;color:#16796b">${otp}</div><p>This OTP expires in ${OTP_MINUTES} minutes. Do not share it.</p></div></div>`; }
async function sendOtpEmail(email, role, otp) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) throw new Error("Email service is not configured. Add EMAIL_USER and EMAIL_PASS to backend/.env.");
  const transporter = nodemailer.createTransport({ service: process.env.EMAIL_SERVICE || "gmail", auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  await transporter.sendMail({ from: `NXTURE Campus Event OS <${process.env.EMAIL_USER}>`, to: email, subject: "NXTURE Email Verification OTP", html: otpHtml(otp, role) });
}


function emailEscape(value) { return String(value ?? "—").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch])); }
async function sendNewEventAnnouncementEmails(event, students) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return { sent: 0, failed: students.length, skipped: true };
  if (!students.length) return { sent: 0, failed: 0 };
  const transporter = nodemailer.createTransport({ service: process.env.EMAIL_SERVICE || "gmail", auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  const safe = v => emailEscape(v);
  const details = [
    ["Category",event.category],["Description",event.description],["Date",event.date],["Time",event.time],["Venue",event.venue],
    ["Eligibility",event.eligibility],["Objectives",event.objectives],["Participation",event.participationDetails],
    ["Prizes",event.prizes],["Certificates",event.certificateDetails],["Registration fee",Number(event.isPaid)?`₹${event.registrationFee}`:"Free"],
    ["Registration window",`${event.registrationStart||"Now"} to ${event.registrationEnd||"Event date"}`],["Rules & guidelines",event.rules]
  ].filter(([,v])=>v!==null&&v!==undefined&&String(v).trim()!=="");
  const rows=details.map(([k,v])=>`<tr><td style="padding:10px;border-bottom:1px solid #e7edf2;color:#65758a;font-weight:700;width:34%">${safe(k)}</td><td style="padding:10px;border-bottom:1px solid #e7edf2;color:#1c2c42;white-space:pre-line">${safe(v)}</td></tr>`).join("");
  const html=`<div style="font-family:Arial,sans-serif;background:#f3f7fb;padding:28px"><div style="max-width:650px;margin:auto;background:#fff;border:1px solid #e2eaf1;border-radius:18px;overflow:hidden"><div style="padding:26px;background:linear-gradient(120deg,#08264a,#0b8f89);color:#fff"><div style="font-size:12px;letter-spacing:2px">NXTURE EVENTOS</div><h1 style="margin:12px 0 5px;font-size:25px">New event announced</h1><p style="margin:0">${safe(event.title)}</p></div><div style="padding:24px"><p>Hello,</p><p>A new event has been published on NXTURE. Here are the event details:</p><table style="width:100%;border-collapse:collapse">${rows}</table><p style="margin-top:22px">Log in to your NXTURE student dashboard to view the event and register.</p><p>Regards,<br><strong>Team NXTURE</strong></p></div></div></div>`;
  let sent=0,failed=0;
  for (const student of students) { try { await transporter.sendMail({from:`NXTURE EventOS <${process.env.EMAIL_USER}>`,to:student.email,subject:`New NXTURE Event: ${event.title}`,html});sent++; } catch(err) { failed++; console.error(`Event announcement email failed for student ${student.id}:`,err.message); } }
  return {sent,failed};
}

async function sendRegistrationSuccessEmail({ email, studentName, eventTitle, organizerCollege, participationType, isPaid, paymentReference }) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) throw new Error("Email service is not configured. Add EMAIL_USER and EMAIL_PASS to backend/.env.");
  const transporter = nodemailer.createTransport({ service: process.env.EMAIL_SERVICE || "gmail", auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  const participationLabel = participationType === "inter_college" ? "Inter-college" : participationType === "open" ? "Open to all colleges" : "Organizing college only";
  const paymentLine = isPaid ? `<p><strong>Payment status:</strong> Pending verification${paymentReference ? ` (Reference: ${paymentReference})` : ""}</p>` : `<p><strong>Payment:</strong> Free event</p>`;
  const html = `<div style="font-family:Arial,sans-serif;background:#f4f7f6;padding:32px"><div style="max-width:600px;margin:auto;background:white;border-radius:18px;padding:32px;border:1px solid #e5ebe8"><h2 style="color:#153d35">NXTURE Campus Event OS</h2><h3>Event Registration Successful</h3><p>Hello ${studentName || "Student"},</p><p>Your registration for <strong>${eventTitle}</strong> has been successfully recorded on NXTURE.</p><div style="background:#eef7f4;border-radius:12px;padding:18px;margin:20px 0"><p><strong>Event:</strong> ${eventTitle}</p><p><strong>Organizer:</strong> ${organizerCollege || "—"}</p><p><strong>Participation:</strong> ${participationLabel}</p>${paymentLine}</div><p>You can view the event, updates, phase results and your registration QR from your NXTURE dashboard.</p><p>Regards,<br><strong>Team NXTURE</strong></p></div></div>`;
  await transporter.sendMail({ from: `NXTURE Campus Event OS <${process.env.EMAIL_USER}>`, to: email, subject: `Registration Successful – ${eventTitle}`, html });
}
async function sendPaymentStatusEmail({ email, studentName, eventTitle, paymentReference, status, fee }) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) throw new Error("Email service is not configured. Add EMAIL_USER and EMAIL_PASS to backend/.env.");
  const transporter = nodemailer.createTransport({ service: process.env.EMAIL_SERVICE || "gmail", auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  const verified = status === "verified";
  const subject = verified ? `Payment Verified – ${eventTitle}` : `Payment Rejected – ${eventTitle}`;
  const heading = verified ? "Payment Verified" : "Payment Rejected";
  const message = verified
    ? "Your payment has been successfully verified and your event registration is confirmed."
    : "Your payment could not be verified. Please contact the event team if you believe this was a mistake.";
  const html = `<div style="font-family:Arial,sans-serif;background:#f4f7f6;padding:32px"><div style="max-width:600px;margin:auto;background:white;border-radius:18px;padding:32px;border:1px solid #e5ebe8"><h2 style="color:#153d35">NXTURE Campus Event OS</h2><h3>${heading}</h3><p>Hello ${studentName || "Student"},</p><p>${message}</p><div style="background:#eef7f4;border-radius:12px;padding:18px;margin:20px 0"><p><strong>Event:</strong> ${eventTitle}</p><p><strong>Payment reference:</strong> ${paymentReference || "—"}</p><p><strong>Amount:</strong> ₹${fee ?? "—"}</p><p><strong>Payment status:</strong> ${verified ? "Verified" : "Rejected"}</p></div><p>Regards,<br><strong>Team NXTURE</strong></p></div></div>`;
  await transporter.sendMail({ from: `NXTURE Campus Event OS <${process.env.EMAIL_USER}>`, to: email, subject, html });
}
async function saveOtp(email, role, otp, expiresAt) {
  const existing = await get("SELECT id FROM users WHERE email = ?", [email]);
  const hash = otpHash(otp);
  if (existing) await run("UPDATE users SET otp_hash=?,otp_expires_at=?,otp_attempts=0,role=? WHERE id=?", [hash, expiresAt, role, existing.id]);
  else await run(`INSERT INTO users(first_name,last_name,email,college,password_hash,role,email_verified,otp_hash,otp_expires_at,otp_attempts) VALUES('Pending','User',?,?,? ,?,0,?,?,0)`, [email, COLLEGE_NAME, "PENDING", role, hash, expiresAt]);
}
async function verifyOtp(email, otp) {
  const user = await get("SELECT id,otp_hash,otp_expires_at,otp_attempts FROM users WHERE email=?", [email]);
  if (!user || !user.otp_hash) return { ok: false, message: "Request a new OTP first." };
  if (new Date(user.otp_expires_at).getTime() < Date.now()) { await run("UPDATE users SET otp_hash=NULL,otp_expires_at=NULL,otp_attempts=0 WHERE id=?", [user.id]); return { ok: false, message: "OTP has expired. Request a new OTP." }; }
  if (user.otp_attempts >= 5) return { ok: false, message: "Too many incorrect attempts. Request a new OTP." };
  if (!bcrypt.compareSync(String(otp), user.otp_hash)) { await run("UPDATE users SET otp_attempts=otp_attempts+1 WHERE id=?", [user.id]); return { ok: false, message: "Invalid OTP." }; }
  await run("UPDATE users SET email_verified=1,otp_hash=NULL,otp_expires_at=NULL,otp_attempts=0 WHERE id=?", [user.id]);
  return { ok: true };
}
function auth(requiredRole) {
  return async (req, res, next) => {
    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Authentication required." });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (requiredRole && decoded.role !== requiredRole) return res.status(403).json({ message: "You do not have permission for this resource." });
      const user = await get("SELECT id,first_name,last_name,email,student_id,college,department,year,designation,role FROM users WHERE id=?", [decoded.id]);
      if (!user) return res.status(401).json({ message: "User account no longer exists." });
      req.user = user; next();
    } catch { res.status(401).json({ message: "Invalid or expired session." }); }
  };
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, file.fieldname === "paymentQr" ? paymentUploadDir : eventUploadDir),
  filename: (req, file, cb) => {
    const safe = path.extname(file.originalname).toLowerCase() || ".bin";
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2,9)}${safe}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.mimetype)) return cb(new Error("Only JPG, PNG or WEBP images are allowed."));
    cb(null, true);
  }
});
const submissionStorage = multer.diskStorage({destination:(req,file,cb)=>{const dir=path.join(uploadRoot,"submissions");fs.mkdirSync(dir,{recursive:true});cb(null,dir);},filename:(req,file,cb)=>{const ext=path.extname(file.originalname).toLowerCase();cb(null,`${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);}});
const submissionUpload = multer({storage:submissionStorage,limits:{fileSize:20*1024*1024},fileFilter:(req,file,cb)=>{const allowed=/\.(pdf|ppt|pptx|doc|docx|zip)$/i.test(file.originalname);if(!allowed)return cb(new Error("Upload PDF, PPT, PPTX, DOC, DOCX or ZIP files only."));cb(null,true);}});

async function initDatabase() {
  // Temporarily disable FK enforcement while rebuilding users for college-scoped student IDs.
  await run("PRAGMA foreign_keys = OFF");
  const existing = await get("SELECT name,sql FROM sqlite_master WHERE type='table' AND name='users'");
  if (!existing) {
    await run(`CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT,first_name TEXT NOT NULL,last_name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,student_id TEXT UNIQUE,college TEXT NOT NULL,department TEXT,year INTEGER,designation TEXT,phone TEXT,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('student','faculty','admin')),email_verified INTEGER NOT NULL DEFAULT 0,otp_hash TEXT,otp_expires_at TEXT,otp_attempts INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  } else {
    const cols = await all("PRAGMA table_info(users)"); const names = cols.map(c => c.name);
    for (const [name,type] of [["designation","TEXT"],["email_verified","INTEGER NOT NULL DEFAULT 0"],["otp_hash","TEXT"],["otp_expires_at","TEXT"],["otp_attempts","INTEGER NOT NULL DEFAULT 0"]]) if (!names.includes(name)) await run(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
    if (existing.sql && existing.sql.includes("CHECK(role IN ('student', 'admin'))")) {
      await run(`CREATE TABLE users_new(id INTEGER PRIMARY KEY AUTOINCREMENT,first_name TEXT NOT NULL,last_name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,student_id TEXT UNIQUE,college TEXT NOT NULL,department TEXT,year INTEGER,designation TEXT,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('student','faculty','admin')),email_verified INTEGER NOT NULL DEFAULT 0,otp_hash TEXT,otp_expires_at TEXT,otp_attempts INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      await run(`INSERT INTO users_new(id,first_name,last_name,email,student_id,college,department,year,password_hash,role,created_at,designation,email_verified,otp_hash,otp_expires_at,otp_attempts) SELECT id,first_name,last_name,email,student_id,college,department,year,password_hash,role,created_at,designation,email_verified,otp_hash,otp_expires_at,otp_attempts FROM users`);
      await run("DROP TABLE users"); await run("ALTER TABLE users_new RENAME TO users");
    }
  }
  // Student IDs are issued independently by each institution, so uniqueness is scoped to college.
  const currentUsersSchema = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
  if (currentUsersSchema?.sql && /student_id\s+TEXT\s+UNIQUE/i.test(currentUsersSchema.sql)) {
    await run("CREATE TABLE users_rebuilt(id INTEGER PRIMARY KEY AUTOINCREMENT,first_name TEXT NOT NULL,last_name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,student_id TEXT,college TEXT NOT NULL,department TEXT,year INTEGER,designation TEXT,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('student','faculty','admin')),email_verified INTEGER NOT NULL DEFAULT 0,otp_hash TEXT,otp_expires_at TEXT,otp_attempts INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(student_id,college))");
    await run("INSERT INTO users_rebuilt(id,first_name,last_name,email,student_id,college,department,year,designation,password_hash,role,email_verified,otp_hash,otp_expires_at,otp_attempts,created_at) SELECT id,first_name,last_name,email,student_id,college,department,year,designation,password_hash,role,email_verified,otp_hash,otp_expires_at,otp_attempts,created_at FROM users");
    await run("DROP TABLE users");
    await run("ALTER TABLE users_rebuilt RENAME TO users");
  }
  await run("PRAGMA foreign_keys = ON");
  const eventTable = await get("SELECT name FROM sqlite_master WHERE type='table' AND name='events'");
  if (!eventTable) await run(`CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,college TEXT NOT NULL,title TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,date TEXT NOT NULL,time TEXT NOT NULL,venue TEXT NOT NULL,capacity INTEGER,registration_start TEXT,registration_end TEXT,image_url TEXT,is_paid INTEGER NOT NULL DEFAULT 0,registration_fee REAL NOT NULL DEFAULT 0,payment_qr_url TEXT,responsible_faculty_id INTEGER,status TEXT NOT NULL DEFAULT 'published',created_by INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(created_by) REFERENCES users(id),FOREIGN KEY(responsible_faculty_id) REFERENCES users(id))`);
  else {
    const cols = await all("PRAGMA table_info(events)"); const names = cols.map(c => c.name);
    for (const [name,type] of [["image_url","TEXT"],["is_paid","INTEGER NOT NULL DEFAULT 0"],["registration_fee","REAL NOT NULL DEFAULT 0"],["payment_qr_url","TEXT"],["responsible_faculty_id","INTEGER"],["status","TEXT NOT NULL DEFAULT 'published'"]]) if (!names.includes(name)) await run(`ALTER TABLE events ADD COLUMN ${name} ${type}`);
  }
  await run(`CREATE TABLE IF NOT EXISTS registrations(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,student_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'registered',payment_reference TEXT,payment_status TEXT NOT NULL DEFAULT 'not_required',qr_token TEXT UNIQUE,registered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,student_id),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE)`);
  const regCols = await all("PRAGMA table_info(registrations)"); const regNames = regCols.map(c=>c.name);
  for (const [name,type] of [["payment_reference","TEXT"],["payment_status","TEXT NOT NULL DEFAULT 'not_required'"],["qr_token","TEXT"]]) if(!regNames.includes(name)) await run(`ALTER TABLE registrations ADD COLUMN ${name} ${type}`);
  const missingQr = await all("SELECT id FROM registrations WHERE qr_token IS NULL OR TRIM(qr_token)=''");
  for (const row of missingQr) await run("UPDATE registrations SET qr_token=? WHERE id=?", [crypto.randomBytes(24).toString("hex"), row.id]);
  await run("CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_qr_token ON registrations(qr_token)");
  await run(`CREATE TABLE IF NOT EXISTS attendance(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,student_id INTEGER NOT NULL,attended_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,student_id),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await run(`CREATE TABLE IF NOT EXISTS certificates(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,student_id INTEGER NOT NULL,certificate_url TEXT,verification_code TEXT UNIQUE,issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,student_id),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE)`);
  const certCols = await all("PRAGMA table_info(certificates)"); const certNames = certCols.map(c=>c.name);
  if (!certNames.includes("verification_code")) await run("ALTER TABLE certificates ADD COLUMN verification_code TEXT");
  const missingCertCodes = await all("SELECT id FROM certificates WHERE verification_code IS NULL OR TRIM(verification_code)=''");
  for (const row of missingCertCodes) await run("UPDATE certificates SET verification_code=? WHERE id=?", [crypto.randomBytes(12).toString("hex"), row.id]);
  await run("CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_verification_code ON certificates(verification_code)");
  await run(`CREATE TABLE IF NOT EXISTS student_feedback(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL,college TEXT NOT NULL,rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await run(`CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL,title TEXT NOT NULL,message TEXT NOT NULL,type TEXT NOT NULL DEFAULT 'info',event_id INTEGER,read_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE)`);
  await run(`CREATE TABLE IF NOT EXISTS colleges(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,short_name TEXT,domain TEXT,city TEXT,state TEXT,verified INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await run("INSERT OR IGNORE INTO colleges(name,short_name,city,state,verified) VALUES(?,?,?,?,1)",[COLLEGE_NAME,"ATME","Mysore","Karnataka"]);
  const eventCols = await all("PRAGMA table_info(events)"); const eventNames = eventCols.map(c=>c.name);
  for (const [name,type] of [["participation_type","TEXT NOT NULL DEFAULT 'college'"],["registration_mode","TEXT NOT NULL DEFAULT 'individual'"],["team_size","INTEGER NOT NULL DEFAULT 4"],["objectives","TEXT"],["prizes","TEXT"],["certificate_details","TEXT"],["participation_details","TEXT"],["rules","TEXT"],["eligibility","TEXT"]]) if(!eventNames.includes(name)) await run(`ALTER TABLE events ADD COLUMN ${name} ${type}`);
  await run(`CREATE TABLE IF NOT EXISTS event_phases(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,phase_number INTEGER NOT NULL,phase_name TEXT NOT NULL,description TEXT,start_date TEXT,end_date TEXT,status TEXT NOT NULL DEFAULT 'upcoming',result_published INTEGER NOT NULL DEFAULT 0,result_title TEXT,result_details TEXT,result_url TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,phase_number),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE)`);
  await run(`CREATE TABLE IF NOT EXISTS event_coordinators(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,student_id INTEGER NOT NULL,assigned_by INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'active',assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,revoked_at TEXT,UNIQUE(event_id,student_id),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id),FOREIGN KEY(assigned_by) REFERENCES users(id))`);
  await run(`CREATE INDEX IF NOT EXISTS idx_event_coordinators_student ON event_coordinators(student_id,status)`);
  await run(`CREATE TABLE IF NOT EXISTS event_submissions(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,phase_id INTEGER NOT NULL,student_id INTEGER NOT NULL,uploaded_by INTEGER NOT NULL,file_name TEXT NOT NULL,file_url TEXT NOT NULL,mime_type TEXT,notes TEXT,submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(phase_id) REFERENCES event_phases(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id),FOREIGN KEY(uploaded_by) REFERENCES users(id))`);
  await run(`CREATE TABLE IF NOT EXISTS event_teams(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,captain_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'forming',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,locked_at TEXT,UNIQUE(event_id,captain_id),FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(captain_id) REFERENCES users(id))`);
  await run(`CREATE TABLE IF NOT EXISTS event_team_members(id INTEGER PRIMARY KEY AUTOINCREMENT,team_id INTEGER NOT NULL,event_id INTEGER NOT NULL,student_id INTEGER NOT NULL,member_role TEXT NOT NULL DEFAULT 'member',status TEXT NOT NULL DEFAULT 'invited',invited_by INTEGER NOT NULL,invited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,responded_at TEXT,UNIQUE(event_id,student_id),FOREIGN KEY(team_id) REFERENCES event_teams(id) ON DELETE CASCADE,FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(student_id) REFERENCES users(id),FOREIGN KEY(invited_by) REFERENCES users(id))`);
  await run("CREATE INDEX IF NOT EXISTS idx_team_members_student ON event_team_members(student_id,status)");
  await run("UPDATE users SET college=? WHERE college IS NULL OR TRIM(college)=''", [COLLEGE_NAME]);
  await run("INSERT OR IGNORE INTO colleges(name,verified) SELECT DISTINCT college,1 FROM users WHERE college IS NOT NULL AND TRIM(college)<>?", [COLLEGE_NAME]);
  await run("UPDATE events SET participation_type=COALESCE(NULLIF(participation_type,''),'college') WHERE participation_type IS NULL OR TRIM(participation_type)=''");  await run("CREATE TABLE IF NOT EXISTS event_gallery(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL,uploaded_by INTEGER NOT NULL,image_url TEXT NOT NULL,caption TEXT NOT NULL DEFAULT '',is_published INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,FOREIGN KEY(uploaded_by) REFERENCES users(id))");

  // Keep the Render-configured bootstrap administrator synchronized on startup.
  // This also repairs a stale password when an admin row already exists, without
  // affecting any additional administrator accounts.
  const bootstrapEmail = String(process.env.BOOTSTRAP_ADMIN_EMAIL || "").trim().toLowerCase();
  const bootstrapPassword = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || "");
  const bootstrapFirstName = String(process.env.BOOTSTRAP_ADMIN_FIRST_NAME || "").trim();
  const bootstrapLastName = String(process.env.BOOTSTRAP_ADMIN_LAST_NAME || "").trim();
  const bootstrapCollege = String(process.env.BOOTSTRAP_ADMIN_COLLEGE || COLLEGE_NAME).trim() || COLLEGE_NAME;

  if (bootstrapEmail && bootstrapPassword && bootstrapFirstName && bootstrapLastName) {
    if (!studentEmailValid(bootstrapEmail) || bootstrapPassword.length < 12) {
      throw new Error("Admin bootstrap requires a valid email and a password of at least 12 characters.");
    }

    const emailInUse = await get("SELECT id,role FROM users WHERE email=?", [bootstrapEmail]);
    const passwordHash = await bcrypt.hash(bootstrapPassword, 12);

    if (emailInUse && emailInUse.role !== "admin") {
      throw new Error("Bootstrap admin email is already used by a non-admin account. Choose a different email.");
    }

    if (emailInUse) {
      await run(
        "UPDATE users SET first_name=?,last_name=?,college=?,password_hash=?,email_verified=1 WHERE id=? AND role='admin'",
        [bootstrapFirstName, bootstrapLastName, bootstrapCollege, passwordHash, emailInUse.id]
      );
      console.log("Configured NXTURE bootstrap admin synchronized from deployment environment.");
    } else {
      await run(
        "INSERT INTO users(first_name,last_name,email,student_id,college,password_hash,role,email_verified) VALUES(?,?,?,NULL,?,?, 'admin',1)",
        [bootstrapFirstName, bootstrapLastName, bootstrapEmail, bootstrapCollege, passwordHash]
      );
      console.log("Initial NXTURE admin account created from deployment environment.");
    }

    await run("INSERT OR IGNORE INTO colleges(name,verified) VALUES(?,1)", [bootstrapCollege]);
  } else {
    const adminCount = await get("SELECT COUNT(*) AS count FROM users WHERE role='admin'");
    if (Number(adminCount?.count || 0) === 0) {
      console.warn("No admin account exists. Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, BOOTSTRAP_ADMIN_FIRST_NAME and BOOTSTRAP_ADMIN_LAST_NAME to create the initial admin.");
    }
  }

}

// ---------------- AUTH ----------------
app.post("/api/auth/send-otp", async (req,res)=>{try{const email=String(req.body.email||"").trim().toLowerCase(),role=req.body.role;if(!email||role!=="student")return res.status(400).json({message:"Student email is required."});if(!collegeEmailValid(email,"student"))return res.status(400).json({message:"Enter a valid student email address."});const existing=await get("SELECT id,email_verified FROM users WHERE email=?",[email]);if(existing&&existing.email_verified===1)return res.status(409).json({message:"This email is already registered. Please sign in."});const testMode=String(process.env.STUDENT_OTP_TEST_MODE||"").toLowerCase()==="true";const otp=testMode?"123456":generateOtp(),expiresAt=new Date(Date.now()+OTP_MINUTES*60000).toISOString();if(!testMode)await sendOtpEmail(email,role,otp);await saveOtp(email,role,otp,expiresAt);res.json({message:testMode?"Testing mode enabled. Use test OTP 123456.":"OTP sent successfully. Check your email address.",expiresIn:OTP_MINUTES*60,testMode});}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to send OTP."});}});
app.post("/api/auth/verify-otp",async(req,res)=>{try{const email=String(req.body.email||"").trim().toLowerCase(),otp=String(req.body.otp||""),role=req.body.role;if(!email||!/^[0-9]{6}$/.test(otp)||role!=="student"||!collegeEmailValid(email,"student"))return res.status(400).json({message:"Invalid student email or OTP."});const result=await verifyOtp(email,otp);if(!result.ok)return res.status(400).json({message:result.message});await run("UPDATE users SET role=? WHERE email=?",[role,email]);res.json({message:"Email address verified successfully.",verified:true});}catch(e){console.error(e);res.status(500).json({message:"Unable to verify OTP."});}});
app.post("/api/auth/register",async(req,res)=>{try{const {firstName,lastName,email,role,studentId,department,year,designation,password,college}=req.body;const normalizedEmail=String(email||"").trim().toLowerCase();if(!firstName||!lastName||!normalizedEmail||!role||!department||!password)return res.status(400).json({message:"All required fields must be provided."});if(role!=="student")return res.status(403).json({message:"Faculty accounts must be created by the college administrator."});if(!collegeEmailValid(normalizedEmail,"student"))return res.status(400).json({message:"Use your official student email address."});if(password.length<8)return res.status(400).json({message:"Password must contain at least 8 characters."});if(!studentId||!year)return res.status(400).json({message:"Student ID and year are required for student accounts."});const user=await get("SELECT id,email_verified,role FROM users WHERE email=?",[normalizedEmail]);if(!user||user.email_verified!==1||user.role!==role)return res.status(403).json({message:"Verify your email address with OTP before creating the account."});if(role==="student"){const dup=await get("SELECT id FROM users WHERE student_id=? AND college=? AND id!=?",[String(studentId).trim(),String(college||"").trim(),user.id]);if(dup)return res.status(409).json({message:"This student ID is already registered for that college."});}const hash=await bcrypt.hash(password,12);await run(`UPDATE users SET first_name=?,last_name=?,student_id=?,college=?,department=?,year=?,designation=?,password_hash=? WHERE id=?`,[String(firstName).trim(),String(lastName).trim(),String(studentId).trim(),String(college||"").trim()||COLLEGE_NAME,String(department).trim(),Number(year),null,hash,user.id]);const saved=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department,year,designation,role FROM users WHERE id=?",[user.id]);res.status(201).json({message:"Account created successfully.",token:createToken(saved),user:saved,redirect:"student-dashboard.html"});}catch(e){console.error(e);res.status(500).json({message:"Unable to create account."});}});
app.post("/api/auth/login/request-otp",async(req,res)=>{try{const email=String(req.body.email||"").trim().toLowerCase(),password=req.body.password,role=req.body.role;if(!email||!password||!["student","faculty"].includes(role))return res.status(400).json({message:"Email address, password and account type are required."});if(!collegeEmailValid(email,role))return res.status(400).json({message:"Use the registered email address for this account type."});const user=await get("SELECT id,password_hash,email_verified FROM users WHERE email=? AND role=?",[email,role]);if(!user||user.email_verified!==1)return res.status(401).json({message:"Account not found or email address is not verified."});if(!(await bcrypt.compare(password,user.password_hash)))return res.status(401).json({message:"Invalid email or password."});const testMode=role==="student"&&String(process.env.STUDENT_OTP_TEST_MODE||"").toLowerCase()==="true";const otp=testMode?"123456":generateOtp(),expiresAt=new Date(Date.now()+OTP_MINUTES*60000).toISOString();if(!testMode)await sendOtpEmail(email,role,otp);await run("UPDATE users SET otp_hash=?,otp_expires_at=?,otp_attempts=0 WHERE id=?",[otpHash(otp),expiresAt,user.id]);res.json({message:testMode?"Testing mode enabled. Use test OTP 123456.":"Login OTP sent to your email address.",expiresIn:OTP_MINUTES*60,testMode});}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to send OTP."});}});
app.post("/api/auth/login/verify-otp",async(req,res)=>{try{const email=String(req.body.email||"").trim().toLowerCase(),password=req.body.password,otp=String(req.body.otp||""),role=req.body.role;if(!email||!password||!/^[0-9]{6}$/.test(otp)||!["student","faculty"].includes(role))return res.status(400).json({message:"Email, password, OTP and account type are required."});const user=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department,year,designation,password_hash,role,email_verified FROM users WHERE email=? AND role=?",[email,role]);if(!user||user.email_verified!==1)return res.status(401).json({message:"Account not found or email address is not verified."});if(!(await bcrypt.compare(password,user.password_hash)))return res.status(401).json({message:"Invalid email or password."});const result=await verifyOtp(email,otp);if(!result.ok)return res.status(400).json({message:result.message});delete user.password_hash;delete user.email_verified;const coordinator=await get("SELECT id FROM event_coordinators WHERE student_id=? AND status='active' LIMIT 1",[user.id]);res.json({message:"Login successful.",token:createToken(user),user,redirect:coordinator?"coordinator-dashboard.html":"student-dashboard.html"});}catch(e){console.error(e);res.status(500).json({message:"Unable to complete login."});}});
app.post("/api/auth/login",async(req,res)=>{try{const {email,password,role}=req.body;if(!["admin","faculty"].includes(role))return res.status(400).json({message:"Student accounts must use email OTP login."});const normalizedEmail=String(email||"").trim().toLowerCase();if(role==="faculty"&&!facultyEmailValid(normalizedEmail))return res.status(400).json({message:"Use the official faculty email ending with @atme.edu.in."});const user=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department,year,designation,password_hash,role,email_verified FROM users WHERE email=? AND role=?",[normalizedEmail,role]);if(!user||!(await bcrypt.compare(password||"",user.password_hash)))return res.status(401).json({message:"Invalid email or password."});if(role==="faculty"&&user.email_verified!==1)return res.status(403).json({message:"This faculty account has not been activated by the college admin."});delete user.password_hash;delete user.email_verified;res.json({message:"Login successful.",token:createToken(user),user,redirect:role==="faculty"?"faculty-dashboard.html":"admin-dashboard.html"});}catch(e){console.error(e);res.status(500).json({message:"Unable to log in."});}});

// ---------------- ADMIN ----------------
app.get("/api/admin/profile",auth("admin"),async(req,res)=>{try{const profile=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,college,designation,role FROM users WHERE id=? AND role='admin'",[req.user.id]);if(!profile)return res.status(404).json({message:"Admin profile not found."});res.json({profile});}catch(e){console.error(e);res.status(500).json({message:"Unable to load admin profile."});}});
app.put("/api/admin/profile",auth("admin"),async(req,res)=>{try{const firstName=String(req.body.firstName||"").trim(),lastName=String(req.body.lastName||"").trim(),designation=String(req.body.designation||"").trim();if(!firstName||!lastName)return res.status(400).json({message:"First name and last name are required."});await run("UPDATE users SET first_name=?,last_name=?,designation=? WHERE id=? AND role='admin'",[firstName,lastName,designation||null,req.user.id]);const saved=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,college,designation,role FROM users WHERE id=?",[req.user.id]);res.json({message:"Profile settings saved successfully.",profile:saved});}catch(e){console.error(e);res.status(500).json({message:"Unable to save admin profile."});}});
app.get("/api/admin/faculty",auth("admin"),async(req,res)=>{try{const faculty=await all(`SELECT id,first_name AS firstName,last_name AS lastName,email,department,designation,created_at AS createdAt,email_verified AS emailVerified FROM users WHERE college=? AND role='faculty' ORDER BY first_name,last_name`,[req.user.college]);res.json({faculty});}catch(e){console.error(e);res.status(500).json({message:"Unable to load faculty accounts."});}});
app.put("/api/admin/faculty/:facultyId/password",auth("admin"),async(req,res)=>{try{const facultyId=Number(req.params.facultyId),password=String(req.body.password||"");if(!Number.isInteger(facultyId)||facultyId<=0)return res.status(400).json({message:"Invalid faculty account."});if(password.length<8)return res.status(400).json({message:"New password must contain at least 8 characters."});const faculty=await get("SELECT id FROM users WHERE id=? AND role='faculty' AND college=?",[facultyId,req.user.college]);if(!faculty)return res.status(404).json({message:"Faculty account not found in your college."});const passwordHash=await bcrypt.hash(password,12);await run("UPDATE users SET password_hash=?,otp_hash=NULL,otp_expires_at=NULL,otp_attempts=0 WHERE id=?",[passwordHash,facultyId]);res.json({message:"Faculty password reset successfully. Share the new password securely with the faculty member."});}catch(e){console.error(e);res.status(500).json({message:"Unable to reset faculty password."});}});
app.post("/api/admin/faculty",auth("admin"),async(req,res)=>{try{const {firstName,lastName,email,department,designation,password}=req.body;const normalizedEmail=String(email||"").trim().toLowerCase();if(!firstName||!lastName||!normalizedEmail||!department||!designation||!password)return res.status(400).json({message:"Name, email, department, designation and initial password are required."});if(!facultyEmailValid(normalizedEmail))return res.status(400).json({message:"Faculty email must end with @atme.edu.in."});if(String(password).length<8)return res.status(400).json({message:"Initial password must be at least 8 characters."});if(await get("SELECT id FROM users WHERE email=?",[normalizedEmail]))return res.status(409).json({message:"An account with this email already exists."});const passwordHash=await bcrypt.hash(String(password),12);const result=await run(`INSERT INTO users(first_name,last_name,email,college,department,designation,password_hash,role,email_verified) VALUES(?,?,?,?,?,?,?,'faculty',1)`,[String(firstName).trim(),String(lastName).trim(),normalizedEmail,req.user.college,String(department).trim(),String(designation).trim(),passwordHash]);const faculty=await get(`SELECT id,first_name AS firstName,last_name AS lastName,email,department,designation,created_at AS createdAt,email_verified AS emailVerified FROM users WHERE id=?`,[result.id]);res.status(201).json({message:"Faculty account created successfully.",faculty});}catch(e){console.error(e);res.status(500).json({message:"Unable to create faculty account."});}});

function eventSelect(extra="") { return `SELECT e.id,e.college,e.title,e.category,e.description,e.date,e.time,e.venue,e.capacity,e.registration_start AS registrationStart,e.registration_end AS registrationEnd,e.image_url AS imageUrl,e.is_paid AS isPaid,e.registration_fee AS registrationFee,e.payment_qr_url AS paymentQrUrl,e.responsible_faculty_id AS responsibleFacultyId,e.status,e.participation_type AS participationType,e.registration_mode AS registrationMode,e.team_size AS teamSize,e.objectives,e.prizes,e.certificate_details AS certificateDetails,e.participation_details AS participationDetails,e.rules,e.eligibility,e.created_by AS createdBy,e.created_at AS createdAt,COALESCE((SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id),0) AS registrationCount,(SELECT first_name||' '||last_name FROM users f WHERE f.id=e.responsible_faculty_id) AS responsibleFacultyName ${extra} FROM events e`; }
async function getEvent(id){ return get(`${eventSelect()} WHERE e.id=?`,[id]); }
function eventPayload(req){ const body=req.body||{}; let phases=[]; try{ phases=body.phases ? (typeof body.phases === "string" ? JSON.parse(body.phases) : body.phases) : []; }catch{ phases=[]; } return {title:String(body.title||"").trim(),category:String(body.category||"").trim(),description:String(body.description||"").trim(),date:String(body.date||"").trim(),time:String(body.time||"").trim(),venue:String(body.venue||"").trim(),capacity:body.capacity===""||body.capacity==null?null:Number(body.capacity),registrationStart:body.registrationStart||null,registrationEnd:body.registrationEnd||null,isPaid:body.isPaid==="true"||body.isPaid===true||body.isPaid===1?1:0,registrationFee:body.registrationFee===""||body.registrationFee==null?0:Number(body.registrationFee),responsibleFacultyId:body.responsibleFacultyId?Number(body.responsibleFacultyId):null,participationType:["college","inter_college","open"].includes(String(body.participationType||"college"))?String(body.participationType||"college"):"college",registrationMode:body.registrationMode==="team"?"team":"individual",teamSize:body.registrationMode==="team"?Math.min(4,Math.max(2,Number(body.teamSize)||4)):1,objectives:String(body.objectives||"").trim(),prizes:String(body.prizes||"").trim(),certificateDetails:String(body.certificateDetails||"").trim(),participationDetails:String(body.participationDetails||"").trim(),rules:String(body.rules||"").trim(),eligibility:String(body.eligibility||"").trim(),phases:Array.isArray(phases)?phases:[]}; }
async function syncEventPhases(eventId, phases=[]){
  const existing=await all("SELECT id,phase_number AS phaseNumber FROM event_phases WHERE event_id=?",[eventId]);
  const keep=new Set();
  for(const phase of phases){
    const old=existing.find(x=>Number(x.phaseNumber)===Number(phase.phaseNumber));
    if(old){keep.add(old.id);await run(`UPDATE event_phases SET phase_name=?,description=?,start_date=?,end_date=?,status=?,result_published=?,result_title=?,result_details=?,result_url=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[phase.phaseName,phase.description,phase.startDate,phase.endDate,phase.status,phase.resultPublished?1:0,phase.resultTitle,phase.resultDetails,phase.resultUrl,old.id]);}
    else await run(`INSERT INTO event_phases(event_id,phase_number,phase_name,description,start_date,end_date,status,result_published,result_title,result_details,result_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`,[eventId,phase.phaseNumber,phase.phaseName,phase.description,phase.startDate,phase.endDate,phase.status,phase.resultPublished?1:0,phase.resultTitle,phase.resultDetails,phase.resultUrl]);
  }
  for(const old of existing.filter(x=>!keep.has(x.id))){
    const submitted=await get("SELECT id FROM event_submissions WHERE phase_id=? LIMIT 1",[old.id]);
    const published=await get("SELECT id FROM event_phases WHERE id=? AND result_published=1",[old.id]);
    if(!submitted&&!published)await run("DELETE FROM event_phases WHERE id=?",[old.id]);
    else await run("UPDATE event_phases SET status='completed',updated_at=CURRENT_TIMESTAMP WHERE id=?",[old.id]);
  }
}
async function notifyEligibleStudents(eventId,title,category){const event=await getEvent(eventId);if(!event)return {notified:0,email:{sent:0,failed:0}};let students=await all(`SELECT id,email,college FROM users WHERE role='student' AND email_verified=1`);if(event.participationType==='college')students=students.filter(student=>sameCollege(student.college,event.college));const summary=[event.description,event.date&&`Date: ${event.date}`,event.time&&`Time: ${event.time}`,event.venue&&`Venue: ${event.venue}`,event.isPaid?`Fee: ₹${event.registrationFee}`:'Free event',event.eligibility&&`Eligibility: ${event.eligibility}`,event.prizes&&`Prizes: ${event.prizes}`,event.certificateDetails&&`Certificates: ${event.certificateDetails}`].filter(Boolean).join(' • ');for(const student of students)await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[student.id,"New event: "+title,summary||`A new ${category} event is available on NXTURE.` ,"event",eventId]);const email=await sendNewEventAnnouncementEmails(event,students);return {notified:students.length,email};}
async function getEventPhases(eventId){return all(`SELECT id,event_id AS eventId,phase_number AS phaseNumber,phase_name AS phaseName,description,start_date AS startDate,end_date AS endDate,status,result_published AS resultPublished,result_title AS resultTitle,result_details AS resultDetails,result_url AS resultUrl,updated_at AS updatedAt FROM event_phases WHERE event_id=? ORDER BY phase_number`,[eventId]);}
async function validateEventPayload(p,college){if(!p.title||!p.category||!p.description||!p.date||!p.time||!p.venue)throw new Error("Title, category, description, date, time and venue are required.");if(p.capacity!==null&&(!Number.isInteger(p.capacity)||p.capacity<1))throw new Error("Participant limit must be a positive number.");if(!p.responsibleFacultyId)throw new Error("Select a responsible faculty member so the event appears in their faculty dashboard.");if(p.isPaid&&(!Number.isFinite(p.registrationFee)||p.registrationFee<=0))throw new Error("Paid events need a registration fee greater than zero.");if(p.responsibleFacultyId){const f=await get("SELECT id FROM users WHERE id=? AND college=? AND role='faculty'",[p.responsibleFacultyId,college]);if(!f)throw new Error("Selected responsible faculty member is not valid for this college.");}p.phases=p.phases.filter((x,i)=>x&&String(x.phaseName||x.name||"").trim()).map((x,i)=>({phaseNumber:i+1,phaseName:String(x.phaseName||x.name||`Phase ${i+1}`).trim(),description:String(x.description||"").trim(),startDate:x.startDate||null,endDate:x.endDate||null,status:["upcoming","active","completed"].includes(x.status)?x.status:"upcoming",resultPublished:Boolean(x.resultPublished),resultTitle:String(x.resultTitle||"").trim(),resultDetails:String(x.resultDetails||"").trim(),resultUrl:String(x.resultUrl||"").trim()}));}
app.get("/api/admin/dashboard",auth("admin"),async(req,res)=>{try{const events=await all(`${eventSelect()} WHERE e.college=? ORDER BY datetime(e.created_at) DESC`,[req.user.college]);const registrations=await all(`SELECT r.id,r.event_id AS eventId,r.student_id AS studentId,r.status,r.payment_reference AS paymentReference,r.payment_status AS paymentStatus,r.registered_at AS registeredAt,e.title AS eventTitle,e.is_paid AS isPaid,e.registration_fee AS registrationFee,(u.first_name||' '||u.last_name) AS studentName,u.student_id AS studentCode,u.email AS studentEmail,u.college AS studentCollege,u.department,u.year,CASE WHEN a.id IS NULL THEN 0 ELSE 1 END AS attended,CASE WHEN c.id IS NULL THEN 0 ELSE 1 END AS certificateIssued,c.certificate_url AS certificateUrl,c.verification_code AS verificationCode FROM registrations r JOIN events e ON e.id=r.event_id JOIN users u ON u.id=r.student_id LEFT JOIN attendance a ON a.event_id=r.event_id AND a.student_id=r.student_id LEFT JOIN certificates c ON c.event_id=r.event_id AND c.student_id=r.student_id WHERE e.college=? ORDER BY r.registered_at DESC`,[req.user.college]);const students=await all(`SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department,year,created_at AS createdAt FROM users WHERE role='student' AND email_verified=1 ORDER BY college,first_name,last_name`);const faculty=await all(`SELECT id,first_name AS firstName,last_name AS lastName,email,department,designation,created_at AS createdAt,email_verified AS emailVerified FROM users WHERE college=? AND role='faculty' ORDER BY first_name,last_name`,[req.user.college]);const attendance=await all(`SELECT COUNT(*) AS count FROM attendance a JOIN events e ON e.id=a.event_id WHERE e.college=?`,[req.user.college]);const certificates=await all(`SELECT COUNT(*) AS count FROM certificates c JOIN events e ON e.id=c.event_id WHERE e.college=?`,[req.user.college]);const feedback=await all(`SELECT f.id,f.rating,f.message,f.created_at AS createdAt,(u.first_name||' '||u.last_name) AS studentName,u.student_id AS studentCode,u.department FROM student_feedback f JOIN users u ON u.id=f.student_id WHERE f.college=? ORDER BY f.created_at DESC`,[req.user.college]);
const statusCounts=await all(`SELECT COALESCE(status,'published') AS status,COUNT(*) AS count FROM events WHERE college=? GROUP BY COALESCE(status,'published')`,[req.user.college]);
const categoryCounts=await all(`SELECT category,COUNT(*) AS events,COALESCE(SUM(registrationCount),0) AS registrations FROM (${eventSelect()}) q WHERE college=? GROUP BY category ORDER BY events DESC`,[req.user.college]);
const paymentCounts=await all(`SELECT payment_status AS status,COUNT(*) AS count FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.college=? AND e.is_paid=1 GROUP BY payment_status`,[req.user.college]);
const currentYear=new Date().getFullYear();
const monthlyRows=await all(`SELECT strftime('%m',e.date) AS month,COUNT(*) AS count FROM events e WHERE e.college=? AND strftime('%Y',e.date)=? GROUP BY strftime('%m',e.date) ORDER BY month`,[req.user.college,String(currentYear)]);
const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthlyEventCounts=monthNames.map((label,i)=>({label,count:Number(monthlyRows.find(x=>Number(x.month)===i+1)?.count||0)}));
const eventCategoryRows=await all(`SELECT COALESCE(category,'Other') AS label,COUNT(*) AS count FROM events WHERE college=? GROUP BY COALESCE(category,'Other') ORDER BY count DESC`,[req.user.college]);
const eventCategoryCounts=eventCategoryRows.map(x=>({label:x.label,count:Number(x.count||0)}));
res.json({events,registrations,students,faculty,feedback,attendanceCount:Number(attendance[0]?.count||0),certificateCount:Number(certificates[0]?.count||0),analytics:{statusCounts,categoryCounts,paymentCounts,monthlyEventCounts,eventCategoryCounts}});}catch(e){console.error(e);res.status(500).json({message:"Unable to load admin dashboard."});}});
app.post("/api/admin/registrations/:registrationId/payment",auth("admin"),async(req,res)=>{try{
  const action=String(req.body.action||"").trim().toLowerCase();
  if(!["verify","reject"].includes(action))return res.status(400).json({message:"Choose verify or reject."});
  const reg=await get(`SELECT r.id,r.event_id AS eventId,r.student_id AS studentId,r.payment_reference AS paymentReference,r.payment_status AS paymentStatus,e.title AS eventTitle,e.registration_fee AS registrationFee,e.is_paid AS isPaid,(u.first_name||' '||u.last_name) AS studentName,u.email AS studentEmail FROM registrations r JOIN events e ON e.id=r.event_id JOIN users u ON u.id=r.student_id WHERE r.id=? AND e.college=?`,[req.params.registrationId,req.user.college]);
  if(!reg)return res.status(404).json({message:"Registration not found."});
  if(!reg.isPaid)return res.status(400).json({message:"This registration does not require payment verification."});
  if(!reg.paymentReference)return res.status(400).json({message:"No payment reference was submitted."});
  const nextStatus=action==="verify"?"verified":"rejected";
  await run("UPDATE registrations SET payment_status=? WHERE id=?",[nextStatus,reg.id]);
  const title=action==="verify"?"Payment verified":"Payment rejected";
  const message=action==="verify"?`Your payment for ${reg.eventTitle} has been verified. Your registration is confirmed.`:`Your payment for ${reg.eventTitle} was rejected. Please contact the event team if you need help.`;
  await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[reg.studentId,title,message,"payment",reg.eventId]);
  let emailSent=true; let emailError="";
  try{await sendPaymentStatusEmail({email:reg.studentEmail,studentName:reg.studentName,eventTitle:reg.eventTitle,paymentReference:reg.paymentReference,status:nextStatus,fee:reg.registrationFee});}catch(emailErr){emailSent=false;emailError=emailErr.message||"Unable to send payment email.";console.error(emailErr);}
  res.json({message:action==="verify"?"Payment verified successfully.":"Payment rejected successfully.",paymentStatus:nextStatus,emailSent,emailError:emailSent?undefined:emailError});
}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to update payment status."});}});

app.post("/api/admin/events",auth("admin"),upload.fields([{name:"eventImage",maxCount:1},{name:"paymentQr",maxCount:1}]),async(req,res)=>{try{const p=eventPayload(req);await validateEventPayload(p,req.user.college);const image=req.files?.eventImage?.[0]?`/uploads/events/${req.files.eventImage[0].filename}`:null;const qr=req.files?.paymentQr?.[0]?`/uploads/payments/${req.files.paymentQr[0].filename}`:null;if(p.isPaid&&!qr)return res.status(400).json({message:"Upload a payment QR image for a paid event."});const result=await run(`INSERT INTO events(college,title,category,description,date,time,venue,capacity,registration_start,registration_end,image_url,is_paid,registration_fee,payment_qr_url,responsible_faculty_id,status,participation_type,objectives,prizes,certificate_details,participation_details,rules,eligibility,registration_mode,team_size,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[req.user.college,p.title,p.category,p.description,p.date,p.time,p.venue,p.capacity,p.registrationStart,p.registrationEnd,image,p.isPaid,p.registrationFee,p.isPaid?qr:null,p.responsibleFacultyId,'published',p.participationType,p.objectives,p.prizes,p.certificateDetails,p.participationDetails,p.rules,p.eligibility,p.registrationMode,p.teamSize,req.user.id]);await syncEventPhases(result.id,p.phases);const announcement=await notifyEligibleStudents(result.id,p.title,p.category);res.status(201).json({message:"Event created successfully.",event:await getEvent(result.id),announcement});}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to create event."});}});
app.put("/api/admin/events/:id",auth("admin"),upload.fields([{name:"eventImage",maxCount:1},{name:"paymentQr",maxCount:1}]),async(req,res)=>{try{const current=await getEvent(req.params.id);if(!current||current.college!==req.user.college)return res.status(404).json({message:"Event not found."});const p=eventPayload(req);await validateEventPayload(p,req.user.college);const image=req.files?.eventImage?.[0]?`/uploads/events/${req.files.eventImage[0].filename}`:current.imageUrl;const qr=req.files?.paymentQr?.[0]?`/uploads/payments/${req.files.paymentQr[0].filename}`:current.paymentQrUrl;if(p.isPaid&&!qr)return res.status(400).json({message:"Upload a payment QR image for a paid event."});await run(`UPDATE events SET title=?,category=?,description=?,date=?,time=?,venue=?,capacity=?,registration_start=?,registration_end=?,image_url=?,is_paid=?,registration_fee=?,payment_qr_url=?,responsible_faculty_id=?,participation_type=?,objectives=?,prizes=?,certificate_details=?,participation_details=?,rules=?,eligibility=?,registration_mode=?,team_size=? WHERE id=? AND college=?`,[p.title,p.category,p.description,p.date,p.time,p.venue,p.capacity,p.registrationStart,p.registrationEnd,image,p.isPaid,p.registrationFee,p.isPaid?qr:null,p.responsibleFacultyId,p.participationType,p.objectives,p.prizes,p.certificateDetails,p.participationDetails,p.rules,p.eligibility,p.registrationMode,p.teamSize,req.params.id,req.user.college]);await syncEventPhases(req.params.id,p.phases);res.json({message:"Event updated successfully.",event:await getEvent(req.params.id)});}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to update event."});}});
app.get("/api/admin/events/:id/phases",auth("admin"),async(req,res)=>{try{const event=await getEvent(req.params.id);if(!event||event.college!==req.user.college)return res.status(404).json({message:"Event not found."});res.json({phases:await getEventPhases(event.id)});}catch(e){res.status(500).json({message:"Unable to load phases."});}});
app.put("/api/admin/events/:id/phases",auth("admin"),async(req,res)=>{try{const event=await getEvent(req.params.id);if(!event||event.college!==req.user.college)return res.status(404).json({message:"Event not found."});const phases=Array.isArray(req.body.phases)?req.body.phases:[];const normalized=phases.map((x,i)=>({phaseNumber:i+1,phaseName:String(x.phaseName||`Phase ${i+1}`).trim(),description:String(x.description||"").trim(),startDate:x.startDate||null,endDate:x.endDate||null,status:["upcoming","active","completed"].includes(x.status)?x.status:"upcoming",resultPublished:Boolean(x.resultPublished),resultTitle:String(x.resultTitle||"").trim(),resultDetails:String(x.resultDetails||"").trim(),resultUrl:String(x.resultUrl||"").trim()}));const before=await getEventPhases(event.id);await syncEventPhases(event.id,normalized);for(const phase of normalized.filter(x=>x.resultPublished)){const oldPhase=before.find(x=>Number(x.phaseNumber)===Number(phase.phaseNumber));if(!oldPhase||!oldPhase.resultPublished){const students=await all(`SELECT DISTINCT student_id AS studentId FROM registrations WHERE event_id=?`,[event.id]);for(const st of students)await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[st.studentId,`${phase.phaseName} result published`,phase.resultTitle||`${phase.phaseName} result is now available.`,"phase_result",event.id]);}}res.json({message:"Event phases updated.",phases:await getEventPhases(event.id)});}catch(e){console.error(e);res.status(500).json({message:"Unable to update event phases."});}});
app.patch("/api/admin/events/:id/phases/:phaseId/result",auth("admin"),async(req,res)=>{try{const event=await getEvent(req.params.id);if(!event||event.college!==req.user.college)return res.status(404).json({message:"Event not found."});const phase=await get("SELECT * FROM event_phases WHERE id=? AND event_id=?",[req.params.phaseId,event.id]);if(!phase)return res.status(404).json({message:"Phase not found."});const published=req.body.published!==false;await run(`UPDATE event_phases SET result_published=?,result_title=?,result_details=?,result_url=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[published?1:0,String(req.body.resultTitle||phase.result_title||"").trim(),String(req.body.resultDetails||phase.result_details||"").trim(),String(req.body.resultUrl||phase.result_url||"").trim(),published?"completed":phase.status,phase.id]);if(published&&!phase.result_published){const students=await all(`SELECT DISTINCT student_id AS studentId FROM registrations WHERE event_id=?`,[event.id]);for(const st of students)await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[st.studentId,`${phase.phase_name} result published`,String(req.body.resultTitle||phase.result_title||`${phase.phase_name} result is now available.`),"phase_result",event.id]);}res.json({message:published?"Phase result published successfully.":"Phase result hidden.",phase:(await getEventPhases(event.id)).find(x=>x.id===phase.id)});}catch(e){console.error(e);res.status(500).json({message:"Unable to update phase result."});}});
app.patch("/api/admin/events/:id/status",auth("admin"),async(req,res)=>{try{
  const next=String(req.body.status||"").trim().toLowerCase();
  const allowed=["published","live","completed","cancelled","archived"];
  if(!allowed.includes(next))return res.status(400).json({message:"Invalid event status."});
  const event=await get("SELECT id,title,status,college FROM events WHERE id=? AND college=?",[req.params.id,req.user.college]);
  if(!event)return res.status(404).json({message:"Event not found."});
  const current=String(event.status||"published").toLowerCase();
  const transitions={published:["live","cancelled","archived"],live:["completed","cancelled"],completed:["archived"],cancelled:["archived"],archived:[]};
  if(current!==next && !(transitions[current]||[]).includes(next))return res.status(409).json({message:`Cannot change event from ${current} to ${next}.`});
  await run("UPDATE events SET status=? WHERE id=? AND college=?",[next,event.id,req.user.college]);
  if(["live","completed","cancelled"].includes(next)){
    const message=next==="live"?`${event.title} is now live.`:next==="completed"?`${event.title} has been marked completed.`:`${event.title} has been cancelled.`;
    await run("INSERT INTO notifications(student_id,title,message,type,event_id) SELECT r.student_id,?,?,?,? FROM registrations r WHERE r.event_id=?",[`Event ${next}`,message,"event",event.id,event.id]);
  }
  res.json({message:`Event status changed to ${next}.`,event:await getEvent(event.id)});
}catch(e){console.error(e);res.status(500).json({message:"Unable to update event status."});}});

app.delete("/api/admin/events/:id",auth("admin"),async(req,res)=>{try{const event=await getEvent(req.params.id);if(!event||event.college!==req.user.college)return res.status(404).json({message:"Event not found."});await run("DELETE FROM events WHERE id=? AND college=?",[req.params.id,req.user.college]);res.json({message:"Event deleted successfully."});}catch(e){console.error(e);res.status(500).json({message:"Unable to delete event."});}});

// ---------------- STUDENT ----------------
app.get("/api/student/dashboard",auth("student"),async(req,res)=>{try{let events=await all(`${eventSelect()} WHERE e.status IN ('published','live') AND EXISTS (SELECT 1 FROM users event_creator WHERE event_creator.id=e.created_by AND event_creator.role='admin') ORDER BY datetime(e.date || ' ' || e.time) ASC`);events=events.filter(event=>['inter_college','open'].includes(String(event.participationType||'college').toLowerCase().replace(/-/g,'_'))||sameCollege(event.college,req.user.college));events=await Promise.all(events.map(async event=>({...event,phases:await getEventPhases(event.id)})));let registrations=await all(`SELECT r.id,r.event_id AS eventId,r.status,r.payment_reference AS paymentReference,r.payment_status AS paymentStatus,r.qr_token AS qrToken,r.registered_at AS registeredAt,e.title AS eventTitle,e.college AS organizerCollege,e.participation_type AS participationType,e.objectives,e.prizes,e.certificate_details AS certificateDetails,e.participation_details AS participationDetails,e.rules,e.eligibility,e.date,e.time,e.venue,e.image_url AS imageUrl,e.is_paid AS isPaid,e.registration_fee AS registrationFee,e.payment_qr_url AS paymentQrUrl FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.student_id=? ORDER BY r.registered_at DESC`,[req.user.id]);
    registrations=await Promise.all(registrations.map(async r=>({...r,qrPayload:`NXTURE-REG:${r.qrToken}`,qrImage:await QRCode.toDataURL(`NXTURE-REG:${r.qrToken}`,{width:360,margin:2,errorCorrectionLevel:"M"}),phases:await getEventPhases(r.eventId)})));const attendance=await all(`SELECT a.id,a.event_id AS eventId,a.attended_at AS attendedAt,e.title AS eventTitle FROM attendance a JOIN events e ON e.id=a.event_id WHERE a.student_id=?`,[req.user.id]);const certificates=await all(`SELECT c.id,c.event_id AS eventId,c.certificate_url AS certificateUrl,c.issued_at AS issuedAt,e.title AS eventTitle FROM certificates c JOIN events e ON e.id=c.event_id WHERE c.student_id=?`,[req.user.id]);const notifications=await all(`SELECT id,title,message,type,event_id AS eventId,read_at AS readAt,created_at AS createdAt FROM notifications WHERE student_id=? ORDER BY datetime(created_at) DESC LIMIT 30`,[req.user.id]);const unreadNotifications=await get(`SELECT COUNT(*) AS count FROM notifications WHERE student_id=? AND read_at IS NULL`,[req.user.id]);res.json({events,registrations,attendance,certificates,notifications,unreadNotifications:Number(unreadNotifications?.count||0)});}catch(e){console.error(e);res.status(500).json({message:"Unable to load student dashboard."});}});
app.post("/api/student/events/:eventId/register",auth("student"),async(req,res)=>{try{const event=await getEvent(req.params.eventId);if(!event)return res.status(404).json({message:"Event not found."});if(event.registrationMode==="team")return res.status(409).json({message:"This event requires team registration. Create or join a team from the event details."});if(!["published","live"].includes(String(event.status||"published").toLowerCase()))return res.status(409).json({message:"Registration is not available for this event."});const now=Date.now();if(event.registrationStart&&new Date(event.registrationStart).getTime()>now)return res.status(409).json({message:"Registration has not opened yet."});if(event.registrationEnd&&new Date(event.registrationEnd).getTime()<now)return res.status(409).json({message:"Registration has closed."});const participationType=String(event.participationType||"college").toLowerCase().replace(/-/g,"_");if(participationType==="college"&&!sameCollege(event.college,req.user.college))return res.status(403).json({message:"This event is only open to students of the organizing college."});if(event.capacity!==null&&event.registrationCount>=event.capacity)return res.status(409).json({message:"This event has reached its participant limit."});const paymentReference=String(req.body.paymentReference||"").trim();if(event.isPaid&&!paymentReference)return res.status(400).json({message:"Enter the payment transaction/UTR reference after paying."});const qrToken=crypto.randomBytes(24).toString("hex");
    await run("INSERT INTO registrations(event_id,student_id,payment_reference,payment_status,qr_token) VALUES(?,?,?,?,?)",[event.id,req.user.id,event.isPaid?paymentReference:null,event.isPaid?"submitted":"not_required",qrToken]);await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[req.user.id,"Registration successful",`Your registration for ${event.title} has been recorded${event.isPaid?". Payment reference submitted for verification.":"."}`,"registration",event.id]);let emailSent=true;try{await sendRegistrationSuccessEmail({email:req.user.email,studentName:`${req.user.firstName||""} ${req.user.lastName||""}`.trim(),eventTitle:event.title,organizerCollege:event.college,participationType,isPaid:event.isPaid,paymentReference:event.isPaid?paymentReference:null});}catch(emailErr){emailSent=false;console.error("Registration email failed:",emailErr);}res.status(201).json({message:event.isPaid?"Registration submitted with payment reference.":"Registration successful.",emailSent});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({message:"You are already registered for this event."});console.error(e);res.status(500).json({message:"Unable to register for the event."});}});

app.get("/api/student/team-directory",auth("student"),async(req,res)=>{try{const q=String(req.query.q||"").trim();if(q.length<2)return res.json({students:[]});const like=`%${q}%`;const students=await all(`SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department FROM users WHERE role='student' AND email_verified=1 AND id<>? AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR student_id LIKE ?) ORDER BY first_name,last_name LIMIT 12`,[req.user.id,like,like,like,like]);res.json({students});}catch(e){console.error(e);res.status(500).json({message:"Unable to search students."});}});
app.get("/api/student/team-invitations",auth("student"),async(req,res)=>{try{const invitations=await all(`SELECT m.id AS invitationId,m.team_id AS teamId,t.event_id AS eventId,e.title AS eventTitle,u.first_name||' '||u.last_name AS captainName,u.email AS captainEmail,m.invited_at AS invitedAt FROM event_team_members m JOIN event_teams t ON t.id=m.team_id JOIN events e ON e.id=t.event_id JOIN users u ON u.id=t.captain_id WHERE m.student_id=? AND m.status='invited' ORDER BY m.invited_at DESC`,[req.user.id]);res.json({invitations});}catch(e){console.error(e);res.status(500).json({message:"Unable to load team invitations."});}});
app.post("/api/student/events/:eventId/teams",auth("student"),async(req,res)=>{try{const event=await getEvent(req.params.eventId);if(!event)return res.status(404).json({message:"Event not found."});if(event.registrationMode!=="team")return res.status(409).json({message:"This event uses individual registration."});if(!["published","live"].includes(String(event.status||"").toLowerCase()))return res.status(409).json({message:"Team registration is not open."});const now=Date.now();if(event.registrationStart&&new Date(event.registrationStart).getTime()>now)return res.status(409).json({message:"Registration has not opened yet."});if(event.registrationEnd&&new Date(event.registrationEnd).getTime()<now)return res.status(409).json({message:"Registration has closed."});const reach=String(event.participationType||"college").toLowerCase();if(reach==="college"&&!sameCollege(event.college,req.user.college))return res.status(403).json({message:"This event is only open to students of the organizing college."});const existing=await get("SELECT id FROM event_team_members WHERE event_id=? AND student_id=?",[event.id,req.user.id]);if(existing)return res.status(409).json({message:"You are already part of a team for this event."});const result=await run("INSERT INTO event_teams(event_id,captain_id) VALUES(?,?)",[event.id,req.user.id]);await run("INSERT INTO event_team_members(team_id,event_id,student_id,member_role,status,invited_by,responded_at) VALUES(?,?,?,'captain','accepted',?,CURRENT_TIMESTAMP)",[result.id,event.id,req.user.id,req.user.id]);res.status(201).json({message:"Team created. You are the captain.",teamId:result.id});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({message:"You already created a team for this event."});console.error(e);res.status(500).json({message:"Unable to create team."});}});
app.post("/api/student/teams/:teamId/invitations",auth("student"),async(req,res)=>{try{const team=await get(`SELECT t.id,t.event_id AS eventId,t.captain_id AS captainId,t.status,e.team_size AS teamSize,e.registration_mode AS registrationMode FROM event_teams t JOIN events e ON e.id=t.event_id WHERE t.id=?`,[req.params.teamId]);if(!team||Number(team.captainId)!==Number(req.user.id))return res.status(404).json({message:"Team not found or you are not its captain."});if(team.status!=="forming")return res.status(409).json({message:"This team is locked."});const studentId=Number(req.body.studentId);const student=await get("SELECT id,college FROM users WHERE id=? AND role='student' AND email_verified=1",[studentId]);if(!student)return res.status(404).json({message:"Verified student account not found."});const eventForInvite=await getEvent(team.eventId);if(String(eventForInvite.participationType||"college")==="college"&&!sameCollege(student.college,eventForInvite.college))return res.status(403).json({message:"This event only allows students from the organizing college."});const count=await get("SELECT COUNT(*) AS count FROM event_team_members WHERE team_id=? AND status IN ('accepted','invited')",[team.id]);if(Number(count.count)>=Number(team.teamSize))return res.status(409).json({message:"The team has reached its maximum size of "+team.teamSize+" people, including the captain."});if(await get("SELECT id FROM event_team_members WHERE event_id=? AND student_id=?",[team.eventId,studentId]))return res.status(409).json({message:"This student is already part of or invited to another team for this event."});await run("INSERT INTO event_team_members(team_id,event_id,student_id,member_role,status,invited_by) VALUES(?,?,?,'member','invited',?)",[team.id,team.eventId,studentId,req.user.id]);await run("INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)",[studentId,"Team invitation",`You have been invited to join a team for ${ (await getEvent(team.eventId)).title }. Open your Student Dashboard to respond.`,"team_invitation",team.eventId]);res.status(201).json({message:"Invitation sent successfully."});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({message:"This student already has a team invitation or membership for this event."});console.error(e);res.status(500).json({message:"Unable to send invitation."});}});
app.post("/api/student/team-invitations/:invitationId/respond",auth("student"),async(req,res)=>{try{const action=String(req.body.action||"");if(!["accept","decline"].includes(action))return res.status(400).json({message:"Choose accept or decline."});const invitation=await get(`SELECT m.id,m.team_id AS teamId,m.event_id AS eventId,m.status,t.status AS teamStatus,e.team_size AS teamSize FROM event_team_members m JOIN event_teams t ON t.id=m.team_id JOIN events e ON e.id=m.event_id WHERE m.id=? AND m.student_id=?`,[req.params.invitationId,req.user.id]);if(!invitation||invitation.status!=="invited")return res.status(404).json({message:"Pending invitation not found."});if(invitation.teamStatus!=="forming")return res.status(409).json({message:"This team is no longer accepting members."});if(action==="accept"){const count=await get("SELECT COUNT(*) AS count FROM event_team_members WHERE team_id=? AND status='accepted'",[invitation.teamId]);if(Number(count.count)>=Number(invitation.teamSize))return res.status(409).json({message:"The team is already full."});await run("UPDATE event_team_members SET status='accepted',responded_at=CURRENT_TIMESTAMP WHERE id=?",[invitation.id]);}else await run("UPDATE event_team_members SET status='declined',responded_at=CURRENT_TIMESTAMP WHERE id=?",[invitation.id]);res.json({message:action==="accept"?"You joined the team successfully.":"Invitation declined."});}catch(e){console.error(e);res.status(500).json({message:"Unable to respond to invitation."});}});
app.get("/api/student/events/:eventId/team",auth("student"),async(req,res)=>{try{const membership=await get("SELECT team_id AS teamId FROM event_team_members WHERE event_id=? AND student_id=? AND status='accepted'",[req.params.eventId,req.user.id]);if(!membership)return res.json({team:null});const team=await get("SELECT id,event_id AS eventId,captain_id AS captainId,status,created_at AS createdAt,locked_at AS lockedAt FROM event_teams WHERE id=?",[membership.teamId]);const members=await all(`SELECT m.id,m.student_id AS studentId,m.member_role AS role,m.status,u.first_name AS firstName,u.last_name AS lastName,u.email,u.student_id AS studentCode,u.college,u.department FROM event_team_members m JOIN users u ON u.id=m.student_id WHERE m.team_id=? ORDER BY CASE WHEN m.member_role='captain' THEN 0 ELSE 1 END,m.invited_at`,[membership.teamId]);res.json({team,members});}catch(e){console.error(e);res.status(500).json({message:"Unable to load team."});}});

app.post("/api/student/feedback",auth("student"),async(req,res)=>{try{const rating=Number(req.body.rating),message=String(req.body.message||"").trim();if(!Number.isInteger(rating)||rating<1||rating>5||message.length<5||message.length>1500)return res.status(400).json({message:"Choose a rating and enter feedback between 5 and 1500 characters."});await run("INSERT INTO student_feedback(student_id,college,rating,message) VALUES(?,?,?,?)",[req.user.id,req.user.college,rating,message]);res.status(201).json({message:"Thanks! Your feedback was sent to the college admin."});}catch(e){console.error(e);res.status(500).json({message:"Unable to submit feedback."});}});

// ---------------- FACULTY ----------------
app.get("/api/faculty/dashboard",auth("faculty"),async(req,res)=>{try{const events=await all(`${eventSelect()} WHERE e.responsible_faculty_id=? ORDER BY datetime(e.date||' '||e.time) ASC`,[req.user.id]);const registrations=await all(`SELECT r.id,r.event_id AS eventId,r.student_id AS studentId,r.status,r.payment_reference AS paymentReference,r.payment_status AS paymentStatus,r.registered_at AS registeredAt,e.title AS eventTitle,(u.first_name||' '||u.last_name) AS studentName,u.student_id AS studentCode,u.email AS studentEmail,u.college AS studentCollege,u.department,u.year,CASE WHEN a.id IS NULL THEN 0 ELSE 1 END AS attended,CASE WHEN c.id IS NULL THEN 0 ELSE 1 END AS certificateIssued,c.certificate_url AS certificateUrl,c.verification_code AS verificationCode FROM registrations r JOIN events e ON e.id=r.event_id JOIN users u ON u.id=r.student_id LEFT JOIN attendance a ON a.event_id=r.event_id AND a.student_id=r.student_id LEFT JOIN certificates c ON c.event_id=r.event_id AND c.student_id=r.student_id WHERE e.responsible_faculty_id=? ORDER BY r.registered_at DESC`,[req.user.id]);res.json({events,registrations});}catch(e){console.error(e);res.status(500).json({message:"Unable to load faculty dashboard."});}});
app.post("/api/faculty/events/:eventId/attendance",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[req.params.eventId,req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const studentId=Number(req.body.studentId);const attended=Boolean(req.body.attended);const reg=await get("SELECT id FROM registrations WHERE event_id=? AND student_id=?",[event.id,studentId]);if(!reg)return res.status(404).json({message:"Student is not registered for this event."});if(attended)await run("INSERT OR IGNORE INTO attendance(event_id,student_id) VALUES(?,?)",[event.id,studentId]);else await run("DELETE FROM attendance WHERE event_id=? AND student_id=?",[event.id,studentId]);res.json({message:attended?"Attendance marked.":"Attendance removed."});}catch(e){console.error(e);res.status(500).json({message:"Unable to update attendance."});}});
app.post("/api/faculty/scan-qr",auth("faculty"),async(req,res)=>{try{const raw=String(req.body.qrData||"").trim();const prefix="NXTURE-REG:";if(!raw.startsWith(prefix))return res.status(400).json({message:"This is not a valid NXTURE event registration QR."});const token=raw.slice(prefix.length).trim();if(!/^[a-f0-9]{48}$/i.test(token))return res.status(400).json({message:"Invalid registration QR."});const record=await get(`SELECT r.id,r.event_id AS eventId,r.student_id AS studentId,r.status,r.payment_status AS paymentStatus,e.title AS eventTitle,e.date,e.time,e.venue,e.is_paid AS isPaid,e.responsible_faculty_id AS responsibleFacultyId,(u.first_name||' '||u.last_name) AS studentName,u.student_id AS studentCode,u.email AS studentEmail FROM registrations r JOIN events e ON e.id=r.event_id JOIN users u ON u.id=r.student_id WHERE r.qr_token=?`,[token]);if(!record)return res.status(404).json({message:"Registration QR not found."});if(Number(record.responsibleFacultyId)!==Number(req.user.id))return res.status(403).json({message:"This event is not assigned to you."});if(Number(record.isPaid)===1 && record.paymentStatus!=="verified")return res.status(403).json({message:"Payment is not verified for this registration yet."});const existing=await get("SELECT id,attended_at AS attendedAt FROM attendance WHERE event_id=? AND student_id=?",[record.eventId,record.studentId]);if(existing)return res.status(409).json({message:`Attendance already marked for ${record.studentName}.`,alreadyMarked:true,student:record});await run("INSERT INTO attendance(event_id,student_id) VALUES(?,?)",[record.eventId,record.studentId]);await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[record.studentId,"Attendance confirmed",`Your attendance for ${record.eventTitle} has been marked successfully.` ,"attendance",record.eventId]);res.json({message:`Attendance marked for ${record.studentName}.`,student:record,attendedAt:new Date().toISOString()});}catch(e){console.error(e);res.status(500).json({message:"Unable to process QR attendance."});}});
app.post("/api/faculty/events/:eventId/certificate",auth("faculty"),async(req,res)=>{try{
  const event=await get("SELECT * FROM events WHERE id=? AND responsible_faculty_id=?",[req.params.eventId,req.user.id]);
  if(!event)return res.status(404).json({message:"This event is not assigned to you."});
  const studentId=Number(req.body.studentId);
  const attendance=await get("SELECT id,attended_at AS attendedAt FROM attendance WHERE event_id=? AND student_id=?",[event.id,studentId]);
  if(!attendance)return res.status(400).json({message:"Mark attendance before issuing a certificate."});
  const student=await get("SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,department,year FROM users WHERE id=? AND role='student'",[studentId]);
  if(!student)return res.status(404).json({message:"Student not found."});
  let cert=await get("SELECT * FROM certificates WHERE event_id=? AND student_id=?",[event.id,studentId]);
  const verificationCode=cert?.verification_code || crypto.randomBytes(12).toString("hex");
  const verifyUrl=`${process.env.PUBLIC_URL||`http://localhost:${PORT}`}/certificate-verify.html?code=${verificationCode}`;
  const pdfName=`certificate-${event.id}-${studentId}-${verificationCode}.pdf`;
  const pdfPath=path.join(certificateDir,pdfName);
  const doc=new PDFDocument({size:"A4",margin:50});
  const qrBuffer=await QRCode.toBuffer(verifyUrl,{width:180,margin:2,errorCorrectionLevel:"M"});
  const stream=fs.createWriteStream(pdfPath);
  doc.pipe(stream);
  doc.fontSize(13).fillColor("#16796b").text("NXTURE",{align:"center"});
  doc.moveDown(1.8);
  doc.fontSize(30).fillColor("#173a35").text("CERTIFICATE OF PARTICIPATION",{align:"center"});
  doc.moveDown(1.2);
  doc.fontSize(14).fillColor("#71817d").text("This certificate is proudly presented to",{align:"center"});
  doc.moveDown(.7);
  doc.fontSize(27).fillColor("#173a35").text(`${student.firstName} ${student.lastName}`,{align:"center"});
  doc.moveDown(.7);
  doc.fontSize(13).fillColor("#4d5f5b").text(`Student ID: ${student.studentId||"—"}   |   ${student.department||"—"}`,{align:"center"});
  doc.moveDown(1.4);
  doc.fontSize(14).text("for successfully participating in",{align:"center"});
  doc.moveDown(.6);
  doc.fontSize(22).fillColor("#16796b").text(event.title,{align:"center"});
  doc.moveDown(.7);
  doc.fontSize(12).fillColor("#71817d").text(`${event.category} • ${event.date} • ${event.venue}`,{align:"center"});
  doc.moveDown(2);
  doc.fontSize(11).fillColor("#71817d").text(`Issued: ${new Date().toLocaleDateString("en-IN")}  |  Certificate ID: NXT-${verificationCode.toUpperCase()}`,{align:"center"});
  doc.image(qrBuffer, {fit:[120,120],align:"center"});
  doc.fontSize(9).fillColor("#71817d").text("Scan the QR code to verify this certificate.",{align:"center"});
  doc.end();
  await new Promise((resolve,reject)=>{stream.on("finish",resolve);stream.on("error",reject);});
  const url=`/uploads/certificates/${pdfName}`;
  if(cert){await run("UPDATE certificates SET certificate_url=?,verification_code=? WHERE id=?",[url,verificationCode,cert.id]);}else{const result=await run("INSERT INTO certificates(event_id,student_id,certificate_url,verification_code) VALUES(?,?,?,?)",[event.id,studentId,url,verificationCode]);cert={id:result.id};}
  await run(`INSERT INTO notifications(student_id,title,message,type,event_id) VALUES(?,?,?,?,?)`,[studentId,"Certificate available",`Your certificate for ${event.title} is ready to download and verify.` ,"certificate",event.id]);
  res.json({message:"Certificate issued successfully.",certificate:{id:cert.id,certificateUrl:url,verificationCode,verifyUrl}});
}catch(e){console.error(e);res.status(500).json({message:"Unable to issue certificate."});}});


app.get("/api/certificates/verify/:code",async(req,res)=>{try{const code=String(req.params.code||"").trim().toLowerCase();const cert=await get(`SELECT c.id,c.certificate_url AS certificateUrl,c.verification_code AS verificationCode,c.issued_at AS issuedAt,e.title AS eventTitle,e.category,e.date,e.venue,(u.first_name||' '||u.last_name) AS studentName,u.student_id AS studentId,u.department FROM certificates c JOIN events e ON e.id=c.event_id JOIN users u ON u.id=c.student_id WHERE lower(c.verification_code)=?`,[code]);if(!cert)return res.status(404).json({valid:false,message:"Certificate not found."});res.json({valid:true,certificate:cert});}catch(e){console.error(e);res.status(500).json({valid:false,message:"Unable to verify certificate."});}});

app.get("/api/student/notifications",auth("student"),async(req,res)=>{try{const notifications=await all(`SELECT id,title,message,type,event_id AS eventId,read_at AS readAt,created_at AS createdAt FROM notifications WHERE student_id=? ORDER BY datetime(created_at) DESC LIMIT 50`,[req.user.id]);const unread=notifications.filter(n=>!n.readAt).length;res.json({notifications,unread});}catch(e){console.error(e);res.status(500).json({message:"Unable to load notifications."});}});
app.post("/api/student/notifications/read",auth("student"),async(req,res)=>{try{if(req.body.id){await run("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND student_id=?",[Number(req.body.id),req.user.id]);}else{await run("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE student_id=? AND read_at IS NULL",[req.user.id]);}res.json({message:"Notifications updated."});}catch(e){console.error(e);res.status(500).json({message:"Unable to update notifications."});}});


function aiTokens(value) {
  const stop = new Set(['what','when','where','which','who','whom','whose','how','can','could','would','should','will','does','did','do','is','are','was','were','the','a','an','and','or','for','to','of','in','on','at','about','tell',' me','please','show','give','details','detail','this','that','it','there','their','my','our','your','with','from','has','have','had','be','i','we','you']);
  return String(value || '').toLowerCase().replace(/[^a-z0-9@.\s-]/g, ' ').split(/\s+/).filter(t => t && t.length > 2 && !stop.has(t));
}

function aiFindEvent(query,events,contextEventId){
  const q=String(query||"").toLowerCase();
  const ranked=events.map(e=>{const title=String(e.title||"").toLowerCase();if(title&&q.includes(title))return {event:e,score:100};const tokens=[...new Set(aiTokens(q))],titleTokens=[...new Set(aiTokens(title))];return {event:e,score:tokens.filter(t=>titleTokens.some(x=>x===t||x.startsWith(t)||t.startsWith(x))).length};}).sort((a,b)=>b.score-a.score);
  if(ranked[0]&&ranked[0].score>0)return ranked[0].event;
  return contextEventId?events.find(e=>Number(e.id)===Number(contextEventId))||null:null;
}
const aiReportFiles=new Map();
function aiSafeHistory(history){return Array.isArray(history)?history.slice(-24).filter(m=>m&&["user","assistant"].includes(m.role)&&typeof m.content==="string").map(m=>({role:m.role,content:m.content.slice(0,1600)})):[];}
function aiDate(value){if(!value)return "Not provided";const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"});}
async function callNxtureAI(query,history,role,events,selectedEvent,eventDetails,studentRegistrations){
  if(!process.env.AI_API_KEY){const e=new Error("Conversational AI is not configured. Add AI_API_KEY and AI_MODEL to backend/.env and your hosting environment, then restart the server.");e.status=503;throw e;}
  const context=selectedEvent?{selectedEvent:Object.assign({},selectedEvent,{phases:eventDetails.phases,metrics:eventDetails.metrics}),otherEvents:events.filter(x=>Number(x.id)!==Number(selectedEvent.id)).map(x=>({id:x.id,title:x.title,date:x.date,venue:x.venue,status:x.status})),studentRegistrations:studentRegistrations||[]}:{availableEvents:events.map(x=>({id:x.id,title:x.title,date:x.date,venue:x.venue,status:x.status,category:x.category,description:x.description})),studentRegistrations:studentRegistrations||[]};
  const system="You are NXTURE's conversational campus event assistant. Answer naturally, not as a keyword matcher. Use conversation history to resolve short follow-ups such as 'date', 'where?' and 'what about prizes?'. Use ONLY the supplied authorized NXTURE database context. Never invent missing data. If a value is absent, say it has not been recorded. If the user asks to create, prepare, export or generate a report/document, return action='report'. Use format='pdf' for PDF and format='docx' for Word/document (default PDF). For reports, write a substantial structured reportMarkdown grounded in the data. Otherwise return action='answer'. Return ONLY valid JSON with keys action, answer, format, reportTitle, reportMarkdown, eventId.";
  const messages=[{role:"system",content:system}].concat(history,[{role:"user",content:"Current request: "+query+"\nAuthenticated role: "+role+"\nAuthorized NXTURE data (JSON):\n"+JSON.stringify(context)}]);
  const base=(process.env.AI_BASE_URL||"https://api.openai.com/v1").replace(/\/+$/,"");
  const response=await fetch(base+"/chat/completions",{method:"POST",headers:{"Authorization":"Bearer "+process.env.AI_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({model:process.env.AI_MODEL||"gemini-3.8-flash",temperature:0.25,response_format:{type:"json_object"},messages})});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.error&&body.error.message||"The AI provider could not complete the request.");
  const content=body.choices&&body.choices[0]&&body.choices[0].message&&body.choices[0].message.content;
  if(!content)throw new Error("The AI provider returned an empty response.");
  try{return JSON.parse(content);}catch{throw new Error("The AI provider returned an invalid response. Please try again.");}
}
async function getEventReportData(eventId){
  const event=await get(eventSelect()+" WHERE e.id=?",[eventId]);if(!event)return null;
  const phasesPromise=getEventPhases(eventId);
  const participantsPromise=all("SELECT r.id,r.status AS registrationStatus,r.payment_status AS paymentStatus,r.payment_reference AS paymentReference,r.registered_at AS registeredAt,u.first_name||' '||u.last_name AS studentName,u.student_id AS studentId,u.department,u.year,CASE WHEN a.id IS NULL THEN 'Not marked' ELSE 'Present' END AS attendanceStatus,CASE WHEN c.id IS NULL THEN 'Not issued' ELSE 'Issued' END AS certificateStatus,c.verification_code AS certificateCode FROM registrations r JOIN users u ON u.id=r.student_id LEFT JOIN attendance a ON a.event_id=r.event_id AND a.student_id=r.student_id LEFT JOIN certificates c ON c.event_id=r.event_id AND c.student_id=r.student_id WHERE r.event_id=? ORDER BY r.registered_at ASC",[eventId]);
  const coordinatorsPromise=all("SELECT u.first_name||' '||u.last_name AS studentName,u.email,u.student_id AS studentId,ec.status,ec.assigned_at AS assignedAt,ec.revoked_at AS revokedAt FROM event_coordinators ec JOIN users u ON u.id=ec.student_id WHERE ec.event_id=? ORDER BY ec.assigned_at ASC",[eventId]);
  const submissionsPromise=all("SELECT p.phase_name AS phaseName,u.first_name||' '||u.last_name AS participantName,s.file_name AS fileName,s.file_url AS fileUrl,s.notes,s.submitted_at AS submittedAt,up.first_name||' '||up.last_name AS uploadedBy FROM event_submissions s JOIN event_phases p ON p.id=s.phase_id JOIN users u ON u.id=s.student_id JOIN users up ON up.id=s.uploaded_by WHERE s.event_id=? ORDER BY s.submitted_at ASC",[eventId]);
  const metricsPromise=get("SELECT (SELECT COUNT(*) FROM registrations WHERE event_id=?) AS registrations,(SELECT COUNT(*) FROM attendance WHERE event_id=?) AS attendance,(SELECT COUNT(*) FROM certificates WHERE event_id=?) AS certificates,(SELECT COUNT(*) FROM registrations WHERE event_id=? AND payment_status='verified') AS verifiedPayments,(SELECT COUNT(*) FROM registrations WHERE event_id=? AND payment_status='pending') AS pendingPayments,(SELECT COUNT(*) FROM registrations WHERE event_id=? AND payment_status='rejected') AS rejectedPayments,(SELECT COUNT(*) FROM event_gallery WHERE event_id=?) AS galleryPhotos,(SELECT COUNT(*) FROM event_gallery WHERE event_id=? AND is_published=1) AS publishedPhotos,(SELECT COUNT(*) FROM event_coordinators WHERE event_id=? AND status='active') AS activeCoordinators,(SELECT COUNT(*) FROM event_submissions WHERE event_id=?) AS submissions",[eventId,eventId,eventId,eventId,eventId,eventId,eventId,eventId,eventId,eventId]);
  const [phases,participants,coordinators,submissions,metrics]=await Promise.all([phasesPromise,participantsPromise,coordinatorsPromise,submissionsPromise,metricsPromise]);return {event,phases,participants,coordinators,submissions,metrics};
}
function reportNarrative(markdown){return String(markdown||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>({text:x.replace(/^#{1,3}\s*/,"").replace(/^[-*]\s+/,"• "),level:/^###\s/.test(x)?3:/^##\s/.test(x)?2:/^#\s/.test(x)?1:0}));}
async function buildAiReport(data,result,format){
  const event=data.event,metrics=data.metrics,phases=data.phases,participants=data.participants,coordinators=data.coordinators||[],submissions=data.submissions||[];
  const title=String(result.reportTitle||event.title+" — Event Report").slice(0,180),narrative=reportNarrative(result.reportMarkdown||result.answer);
  const details=[["Organizer",event.college],["Category",event.category],["Date",aiDate(event.date)],["Time",event.time],["Venue",event.venue],["Coordinator",event.responsibleFacultyName],["Status",event.status],["Participation",event.participationType],["Objectives",event.objectives],["Description",event.description],["Eligibility",event.eligibility],["Rules",event.rules],["Prizes",event.prizes],["Certificates",event.certificateDetails],["Participation details",event.participationDetails],["Registration fee",Number(event.isPaid)?"INR "+event.registrationFee:"Free"]];
  if(format==="docx"){
    const lib=require("docx"),children=[new lib.Paragraph({text:title,heading:lib.HeadingLevel.TITLE}),new lib.Paragraph({text:"Generated from NXTURE database records • "+new Date().toLocaleString("en-IN")}),new lib.Paragraph({text:"Event information",heading:lib.HeadingLevel.HEADING_1})];
    details.forEach(x=>children.push(new lib.Paragraph({children:[new lib.TextRun({text:x[0]+": ",bold:true}),new lib.TextRun({text:String(x[1]||"Not provided")})]})));
    children.push(new lib.Paragraph({text:"AI-prepared report",heading:lib.HeadingLevel.HEADING_1}));
    narrative.forEach(x=>children.push(new lib.Paragraph({text:x.text,heading:x.level===1?lib.HeadingLevel.HEADING_1:x.level===2?lib.HeadingLevel.HEADING_2:x.level===3?lib.HeadingLevel.HEADING_3:undefined})));
    children.push(new lib.Paragraph({text:"Participation and outcomes",heading:lib.HeadingLevel.HEADING_1}),new lib.Paragraph({text:"Registrations: "+metrics.registrations+" | Attendance: "+metrics.attendance+" | Certificates: "+metrics.certificates}),new lib.Paragraph({text:"Payments — verified: "+metrics.verifiedPayments+", pending: "+metrics.pendingPayments+", rejected: "+metrics.rejectedPayments}),new lib.Paragraph({text:"Event phases",heading:lib.HeadingLevel.HEADING_1}));
    if(phases.length)phases.forEach(p=>children.push(new lib.Paragraph({text:"Phase "+p.phaseNumber+": "+p.phaseName+" — "+p.status+(p.description?" — "+p.description:"")+(p.resultPublished?" — Result: "+(p.resultTitle||"Published")+(p.resultDetails?": "+p.resultDetails:""):"")})));
    children.push(new lib.Paragraph({text:"Student coordinators",heading:lib.HeadingLevel.HEADING_1}));
    if(coordinators.length)coordinators.forEach(c=>children.push(new lib.Paragraph({text:c.studentName+" — "+c.status+" — "+c.email+" — Assigned: "+c.assignedAt+(c.revokedAt?" — Revoked: "+c.revokedAt:"")})));
    else children.push(new lib.Paragraph({text:"No student coordinators were assigned."}));
    children.push(new lib.Paragraph({text:"Phase submissions",heading:lib.HeadingLevel.HEADING_1}));
    if(submissions.length)submissions.forEach(x=>children.push(new lib.Paragraph({text:x.phaseName+" — "+x.participantName+" — "+x.fileName+" — Uploaded by "+x.uploadedBy+" — "+x.submittedAt+(x.notes?" — "+x.notes:"")})));
    else children.push(new lib.Paragraph({text:"No phase submissions have been recorded."}));
    children.push(new lib.Paragraph({text:"Registered participants",heading:lib.HeadingLevel.HEADING_1}));
    const rows=[["Student","Student ID","Department","Year","Registration","Payment","Attendance","Certificate"]].concat(participants.map(p=>[p.studentName,p.studentId,p.department,p.year,p.registrationStatus,p.paymentStatus,p.attendanceStatus,p.certificateStatus].map(v=>String(v??"—"))));
    children.push(new lib.Table({width:{size:100,type:lib.WidthType.PERCENTAGE},rows:rows.map(row=>new lib.TableRow({children:row.map(cell=>new lib.TableCell({children:[new lib.Paragraph({text:cell})]}))}))}));
    return lib.Packer.toBuffer(new lib.Document({sections:[{children}]}));
  }
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:"A4",margin:44}),chunks=[];doc.on("data",c=>chunks.push(c));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);
    const heading=(t,n)=>{doc.moveDown(.5);doc.font("Helvetica-Bold").fontSize(n||13).fillColor("#123d36").text(t,{width:500});doc.moveDown(.2);};
    const line=(k,v)=>{doc.font("Helvetica-Bold").fontSize(9).fillColor("#28443f").text(k+": ",{continued:true});doc.font("Helvetica").fillColor("#263238").text(String(v===null||v===undefined||v===""?"Not provided":v),{width:500});};
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#123d36").text(title,{width:500});doc.moveDown(.3);doc.font("Helvetica").fontSize(8).fillColor("#71817d").text("Generated from NXTURE database records • "+new Date().toLocaleString("en-IN"));heading("Event information");
    details.forEach(x=>line(x[0],x[1]));heading("AI-prepared report");
    narrative.forEach(x=>{if(x.level)heading(x.text,x.level===1?15:x.level===2?12:10);else doc.font("Helvetica").fontSize(9).fillColor("#263238").text(x.text,{width:500,paragraphGap:3});});
    heading("Participation and outcomes");line("Registrations",metrics.registrations);line("Attendance",metrics.attendance);line("Certificates issued",metrics.certificates);line("Payments","Verified "+metrics.verifiedPayments+" • Pending "+metrics.pendingPayments+" • Rejected "+metrics.rejectedPayments);
    heading("Event phases");if(phases.length)phases.forEach(p=>line("Phase "+p.phaseNumber+" — "+p.phaseName,p.status+(p.description?" | "+p.description:"")+(p.resultPublished?" | Result: "+(p.resultTitle||"Published")+(p.resultDetails?" — "+p.resultDetails:""):"")));else doc.font("Helvetica").fontSize(9).text("No phases have been recorded.");
    heading("Student coordinators");if(coordinators.length)coordinators.forEach(c=>line(c.studentName+" ("+c.status+")",c.email+" | Assigned: "+c.assignedAt+(c.revokedAt?" | Revoked: "+c.revokedAt:"")));else doc.font("Helvetica").fontSize(9).text("No student coordinators were assigned.");
    heading("Phase submissions");if(submissions.length)submissions.forEach(x=>line(x.phaseName+" — "+x.participantName,x.fileName+" | Uploaded by "+x.uploadedBy+" | "+x.submittedAt+(x.notes?" | "+x.notes:"")));else doc.font("Helvetica").fontSize(9).text("No phase submissions have been recorded.");
    heading("Registered participants");doc.font("Helvetica-Bold").fontSize(7).text("Student | Student ID | Department | Year | Registration | Payment | Attendance | Certificate",{width:500});
    participants.forEach(p=>doc.font("Helvetica").fontSize(7).text([p.studentName,p.studentId,p.department,p.year,p.registrationStatus,p.paymentStatus,p.attendanceStatus,p.certificateStatus].map(v=>String(v??"—")).join(" | "),{width:500}));
    doc.end();
  });
}
async function handleAiAssistant(req,res){
  try{
    const query=String(req.body.query||"").trim(),contextEventId=Number(req.body.contextEventId)||null,role=req.user.role;
    if(!query)return res.status(400).json({message:"Ask a question about NXTURE."});
    if(query.length>1200)return res.status(400).json({message:"Please keep your message below 1,200 characters."});
    let events=[],studentRegistrations=[];
    if(role==="student"){
      events=await all(eventSelect()+" WHERE COALESCE(e.status,'published') IN ('published','live','completed') AND (LOWER(REPLACE(COALESCE(e.participation_type,'college'),'-','_')) IN ('inter_college','open') OR LOWER(TRIM(e.college))=LOWER(TRIM(?))) ORDER BY datetime(e.date||' '||e.time) ASC",[req.user.college]);
      studentRegistrations=await all("SELECT r.status,r.payment_status AS paymentStatus,e.id AS eventId,e.title AS eventTitle,e.date,e.time,e.venue FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.student_id=? ORDER BY r.registered_at DESC",[req.user.id]);
    }else if(role==="faculty")events=await all(eventSelect()+" WHERE e.responsible_faculty_id=? ORDER BY datetime(e.date||' '||e.time) ASC",[req.user.id]);
    else if(role==="admin")events=await all(eventSelect()+" WHERE e.college=? ORDER BY datetime(e.date||' '||e.time) ASC",[req.user.college]);
    const selected=aiFindEvent(query,events,contextEventId)||(events.length===1?events[0]:null);
    const details=selected?await getEventReportData(selected.id):null;
    const result=await callNxtureAI(query,aiSafeHistory(req.body.history),role,events,selected,details,studentRegistrations);
    if(result.action==="report"){
      if(!["admin","faculty"].includes(role))return res.status(403).json({answer:"Only an administrator or the faculty member responsible for the event can generate its full report."});
      if(!selected||!details)return res.json({answer:"Which event should I prepare the report for? Please mention its title."});
      const format=/docx|word|document/.test(query.toLowerCase())?"docx":"pdf";
      const buffer=await buildAiReport(details,result,format),id=crypto.randomUUID();
      aiReportFiles.set(id,{buffer,ownerId:req.user.id,format,eventTitle:selected.title});
      return res.json({answer:result.answer||"I've prepared the "+format.toUpperCase()+" report for "+selected.title+" using its NXTURE records.",grounded:true,eventId:selected.id,eventTitle:selected.title,reportUrl:"/api/ai-reports/"+id,reportFormat:format});
    }
    return res.json({answer:String(result.answer||"I couldn't prepare an answer from the available NXTURE records."),grounded:true,eventId:Number(result.eventId)||selected?.id||null});
  }catch(e){console.error("NXTURE AI assistant error:",e);res.status(e.status||500).json({message:e.message||"The AI assistant could not process your request right now."});}
}
app.post('/api/ai-assistant',auth(),handleAiAssistant);
app.post('/api/student/ai-assistant',auth('student'),handleAiAssistant);




app.get("/api/ai-reports/:reportId",auth(),(req,res)=>{
  const report=aiReportFiles.get(String(req.params.reportId));
  if(!report||Number(report.ownerId)!==Number(req.user.id))return res.status(404).json({message:"Report not found or access denied."});
  const safe=String(report.eventTitle||"event").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(0,70)||"event";
  res.setHeader("Content-Type",report.format==="docx"?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":"application/pdf");
  res.setHeader("Content-Disposition","attachment; filename=\"NXTURE-"+safe+"-Report."+report.format+"\"");
  res.send(report.buffer);
});


async function buildStandaloneEventReport(data){
  const {event,phases,participants,metrics,coordinators=[],submissions=[]}=data;
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:"A4",margin:48,bufferPages:true}),chunks=[];
    doc.on("data",chunk=>chunks.push(chunk));doc.on("error",reject);
    doc.on("end",()=>resolve(Buffer.concat(chunks)));
    const ink="#17352f",muted="#64756f",teal="#16796b",pale="#edf5f2",line="#dce7e2";
    const safe=v=>String(v===null||v===undefined||v===""?"Not provided":v);
    const section=(label)=>{doc.moveDown(0.7);doc.font("Helvetica-Bold").fontSize(13).fillColor(teal).text(label.toUpperCase());doc.moveTo(48,doc.y+5).lineTo(547,doc.y+5).strokeColor(line).lineWidth(1).stroke();doc.moveDown(0.6);};
    const field=(label,value)=>{doc.font("Helvetica-Bold").fontSize(9).fillColor(ink).text(label+": ",{continued:true});doc.font("Helvetica").fontSize(9).fillColor("#263b35").text(safe(value),{width:490});doc.moveDown(0.28);};
    const card=(x,y,w,label,value)=>{doc.roundedRect(x,y,w,62,9).fill(pale);doc.font("Helvetica").fontSize(8).fillColor(muted).text(label.toUpperCase(),x+10,y+11,{width:w-20});doc.font("Helvetica-Bold").fontSize(20).fillColor(ink).text(String(value??0),x+10,y+29,{width:w-20});};
    const title=String(event.title||"Campus Event").slice(0,160);
    // Cover page
    doc.rect(0,0,595,842).fill("#f5f8f7");
    doc.rect(0,0,595,245).fill(ink);
    doc.rect(48,58,54,5).fill("#55c5ad");
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#a9d9ce").text("NXTURE  /  CAMPUS EVENT OS",48,82,{characterSpacing:1.4});
    doc.font("Helvetica-Bold").fontSize(30).fillColor("#ffffff").text("EVENT REPORT",48,160,{width:490});
    doc.font("Helvetica").fontSize(13).fillColor("#dcebe6").text("Official event summary and participation record",48,205,{width:490});
    doc.font("Helvetica-Bold").fontSize(24).fillColor(ink).text(title,48,310,{width:490});
    doc.moveDown(0.6);
    doc.font("Helvetica").fontSize(11).fillColor(muted).text([event.category,aiDate(event.date),event.venue].filter(Boolean).join("  •  "),{width:490});
    doc.roundedRect(48,445,499,128,12).fill("#ffffff");
    doc.font("Helvetica-Bold").fontSize(9).fillColor(teal).text("PREPARED FROM VERIFIED NXTURE RECORDS",68,468);
    doc.font("Helvetica").fontSize(10).fillColor(ink).text("This report consolidates the event information, registrations, attendance, payment status, phases and certificate records available in the NXTURE database at the time of generation.",68,492,{width:455,lineGap:4});
    doc.font("Helvetica").fontSize(9).fillColor(muted).text("Generated: "+new Date().toLocaleString("en-IN"),48,760);
    // Event information page
    doc.addPage();
    doc.font("Helvetica-Bold").fontSize(20).fillColor(ink).text("Event overview",{width:490});
    doc.font("Helvetica").fontSize(9).fillColor(muted).text("Event information and operational details",{width:490});
    section("Event details");
    [["Organizer / College",event.college],["Event category",event.category],["Date",aiDate(event.date)],["Time",event.time],["Venue",event.venue],["Coordinator",event.responsibleFacultyName],["Event status",event.status],["Participation scope",event.participationType],["Registration fee",Number(event.isPaid)?"INR "+event.registrationFee:"Free"],["Eligibility",event.eligibility],["Objectives",event.objectives],["Description",event.description],["Rules and guidelines",event.rules],["Prizes",event.prizes],["Certificate details",event.certificateDetails],["Participation details",event.participationDetails]].forEach(([k,v])=>field(k,v));
    // Metrics and phases
    doc.addPage();doc.font("Helvetica-Bold").fontSize(20).fillColor(ink).text("Participation & outcomes");
    doc.font("Helvetica").fontSize(9).fillColor(muted).text("Database-backed event statistics");
    const y=doc.y+22,w=116;card(48,y,w,"Registrations",metrics.registrations);card(176,y,w,"Attendance",metrics.attendance);card(304,y,w,"Certificates",metrics.certificates);card(432,y,w,"Gallery photos",metrics.galleryPhotos);
    doc.y=y+86;section("Payment summary");
    field("Verified payments",metrics.verifiedPayments);field("Pending payments",metrics.pendingPayments);field("Rejected payments",metrics.rejectedPayments);
    section("Event phases and results");
    if(phases.length)phases.forEach(p=>{field("Phase "+p.phaseNumber+" — "+p.phaseName,[p.status,p.description,p.resultPublished?("Result: "+(p.resultTitle||"Published")+" "+(p.resultDetails||"")):""].filter(Boolean).join(" | "));});
    else doc.font("Helvetica").fontSize(9).fillColor(muted).text("No event phases have been recorded.");
    // Event delivery team and retained operational records
    doc.addPage();doc.font("Helvetica-Bold").fontSize(20).fillColor(ink).text("Coordination & submissions");
    doc.font("Helvetica").fontSize(9).fillColor(muted).text("Faculty-supervised student coordinator assignments and phase submission register");
    doc.moveDown(1);
    section("Student coordinators");
    if(coordinators.length)coordinators.forEach(c=>field(c.studentName+" ("+c.status+")",[c.email,c.studentId?"Student ID: "+c.studentId:"",c.assignedAt?"Assigned: "+c.assignedAt:"",c.revokedAt?"Access revoked: "+c.revokedAt:""].filter(Boolean).join(" | ")));
    else doc.font("Helvetica").fontSize(9).fillColor(muted).text("No student coordinators were assigned.");
    section("Phase submissions");
    if(submissions.length)submissions.forEach((item,index)=>{field((index+1)+". "+item.phaseName,item.participantName+" | "+item.fileName+" | Uploaded by "+item.uploadedBy+" | "+item.submittedAt+(item.notes?" | Notes: "+item.notes:""));});
    else doc.font("Helvetica").fontSize(9).fillColor(muted).text("No phase submissions have been recorded.");
    // Participant register
    doc.addPage();doc.font("Helvetica-Bold").fontSize(20).fillColor(ink).text("Participant register");
    doc.font("Helvetica").fontSize(9).fillColor(muted).text(participants.length+" registration record(s) included");
    doc.moveDown(1);
    const columns=[["Student",130],["Student ID",70],["Department",75],["Year",30],["Payment",62],["Attendance",65],["Certificate",67]];
    const drawHeader=()=>{let x=48;const yy=doc.y;doc.rect(48,yy,499,24).fill(ink);columns.forEach(([label,width])=>{doc.font("Helvetica-Bold").fontSize(7).fillColor("#ffffff").text(label,x+4,yy+8,{width:width-7,ellipsis:true});x+=width;});doc.y=yy+29;};
    drawHeader();
    participants.forEach((p,index)=>{if(doc.y>760){doc.addPage();doc.font("Helvetica-Bold").fontSize(14).fillColor(ink).text("Participant register (continued)");doc.moveDown(.6);drawHeader();}const vals=[p.studentName,p.studentId,p.department,p.year,p.paymentStatus,p.attendanceStatus,p.certificateStatus];let x=48;const yy=doc.y;const rowHeight=30;if(index%2===0)doc.rect(48,yy-3,499,rowHeight).fill("#f1f6f4");vals.forEach((v,i)=>{doc.font("Helvetica").fontSize(7).fillColor(ink).text(safe(v),x+4,yy+5,{width:columns[i][1]-7,height:20,ellipsis:true});x+=columns[i][1];});doc.y=yy+rowHeight;});
    if(!participants.length)doc.font("Helvetica").fontSize(9).fillColor(muted).text("No participant registrations are currently recorded.");
    // Consistent footer on every page
    const range=doc.bufferedPageRange();
    for(let i=0;i<range.count;i++){doc.switchToPage(range.start+i);if(i>0){doc.save();doc.moveTo(48,35).lineTo(547,35).strokeColor(line).stroke();doc.font("Helvetica").fontSize(7).fillColor(muted).text("NXTURE EVENT REPORT  •  "+title,48,22,{width:499});doc.restore();}doc.save();doc.moveTo(48,802).lineTo(547,802).strokeColor(line).stroke();doc.font("Helvetica").fontSize(8).fillColor(muted).text("Confidential event record  |  Generated "+new Date().toLocaleDateString("en-IN"),48,812,{width:400});doc.text("Page "+(i+1)+" of "+range.count,460,812,{width:87,align:"right"});doc.restore();}
    doc.end();
  });
}
app.get("/api/reports/events/:eventId.pdf",auth(),async(req,res)=>{
  try{
    if(!["admin","faculty"].includes(req.user.role))return res.status(403).json({message:"Only administrators and assigned faculty can download event reports."});
    const event=await get("SELECT id,college,responsible_faculty_id FROM events WHERE id=?",[Number(req.params.eventId)]);
    if(!event)return res.status(404).json({message:"Event not found."});
    if(!canManageEvent(req.user,event))return res.status(403).json({message:"You can only download reports for events within your access."});
    const data=await getEventReportData(event.id);if(!data)return res.status(404).json({message:"Event report data not found."});
    const buffer=await buildStandaloneEventReport(data),safe=String(data.event.title||"event").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(0,70)||"event";
    res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition",'attachment; filename="NXTURE-'+safe+'-Event-Report.pdf"');res.setHeader("Content-Length",buffer.length);res.send(buffer);
  }catch(error){console.error("Standalone event report error:",error);res.status(500).json({message:"Unable to generate the event report."});}
});

function canManageEvent(user,event){
  if(!user||!event)return false;
  if(user.role==="admin")return String(user.college||"").toLowerCase()===String(event.college||"").toLowerCase();
  if(user.role==="faculty")return Number(event.responsible_faculty_id)===Number(user.id);
  return false;
}
app.get("/api/events/:eventId/gallery",auth(),async(req,res)=>{
  try{
    const event=await get("SELECT id,college,status,responsible_faculty_id,participation_type FROM events WHERE id=?",[Number(req.params.eventId)]);
    if(!event)return res.status(404).json({message:"Event not found."});
    if(req.user.role==="student"){
      const collegeMatches=sameCollege(event.college,req.user.college);const participation=String(event.participation_type||"college").toLowerCase().replace(/-/g,"_");if(!["published","live","completed"].includes(String(event.status||"published"))||(!collegeMatches&&!["inter_college","open"].includes(participation)))return res.status(404).json({message:"Gallery not available."});
      const photos=await all("SELECT id,image_url AS imageUrl,caption,created_at AS createdAt FROM event_gallery WHERE event_id=? AND is_published=1 ORDER BY created_at DESC",[event.id]);
      return res.json({photos});
    }
    if(!canManageEvent(req.user,event))return res.status(403).json({message:"You can only view galleries for events within your access."});
    const photos=await all("SELECT id,image_url AS imageUrl,caption,is_published AS isPublished,created_at AS createdAt FROM event_gallery WHERE event_id=? ORDER BY created_at DESC",[event.id]);
    res.json({photos});
  }catch(e){console.error(e);res.status(500).json({message:"Unable to load event gallery."});}
});
app.post("/api/events/:eventId/gallery",auth(),upload.single("photo"),async(req,res)=>{
  try{
    const event=await get("SELECT id,college,responsible_faculty_id FROM events WHERE id=?",[Number(req.params.eventId)]);
    if(!event||!canManageEvent(req.user,event)){if(req.file)fs.unlink(req.file.path,()=>{});return res.status(event?403:404).json({message:event?"You can only add photos to events within your access.":"Event not found."});}
    if(!req.file)return res.status(400).json({message:"Choose a JPG, PNG or WEBP image."});
    const caption=String(req.body.caption||"").trim().slice(0,240);
    const result=await run("INSERT INTO event_gallery(event_id,uploaded_by,image_url,caption,is_published) VALUES(?,?,?,?,1)",[event.id,req.user.id,"/uploads/events/"+req.file.filename,caption]);
    const photo=await get("SELECT id,image_url AS imageUrl,caption,is_published AS isPublished,created_at AS createdAt FROM event_gallery WHERE id=?",[result.id]);
    res.status(201).json({message:"Photo added to event gallery.",photo});
  }catch(e){if(req.file)fs.unlink(req.file.path,()=>{});console.error(e);res.status(500).json({message:"Unable to upload photo."});}
});
app.patch("/api/events/:eventId/gallery/:photoId",auth(),async(req,res)=>{
  try{
    const event=await get("SELECT id,college,responsible_faculty_id FROM events WHERE id=?",[Number(req.params.eventId)]);
    if(!event||!canManageEvent(req.user,event))return res.status(event?403:404).json({message:"Event not found or access denied."});
    const photo=await get("SELECT id FROM event_gallery WHERE id=? AND event_id=?",[Number(req.params.photoId),event.id]);
    if(!photo)return res.status(404).json({message:"Photo not found."});
    const published=req.body.isPublished===true||req.body.isPublished===1||req.body.isPublished==="true"?1:0;
    await run("UPDATE event_gallery SET is_published=? WHERE id=?",[published,photo.id]);
    res.json({message:published?"Photo published.":"Photo hidden from students."});
  }catch(e){console.error(e);res.status(500).json({message:"Unable to update photo visibility."});}
});
app.delete("/api/events/:eventId/gallery/:photoId",auth(),async(req,res)=>{
  try{
    const event=await get("SELECT id,college,responsible_faculty_id FROM events WHERE id=?",[Number(req.params.eventId)]);
    if(!event||!canManageEvent(req.user,event))return res.status(event?403:404).json({message:"Event not found or access denied."});
    const photo=await get("SELECT id,image_url AS imageUrl FROM event_gallery WHERE id=? AND event_id=?",[Number(req.params.photoId),event.id]);
    if(!photo)return res.status(404).json({message:"Photo not found."});
    await run("DELETE FROM event_gallery WHERE id=?",[photo.id]);
    const diskPath=path.resolve(uploadRoot,String(photo.imageUrl||"").replace(/^\/uploads\//,""));
    if(diskPath.startsWith(path.resolve(uploadRoot)+path.sep))fs.unlink(diskPath,()=>{});
    res.json({message:"Photo removed from the event gallery."});
  }catch(e){console.error(e);res.status(500).json({message:"Unable to delete photo."});}
});

function coordinatorEventAccess(user,eventId){return get(`SELECT e.id,e.college,e.responsible_faculty_id AS responsibleFacultyId,ec.id AS assignmentId FROM events e LEFT JOIN event_coordinators ec ON ec.event_id=e.id AND ec.student_id=? AND ec.status='active' WHERE e.id=? AND (e.responsible_faculty_id=? OR ec.id IS NOT NULL)`,[user.id,Number(eventId),user.id]);}
app.get("/api/faculty/coordinator-directory",auth("faculty"),async(req,res)=>{try{const students=await all(`SELECT id,first_name AS firstName,last_name AS lastName,email,student_id AS studentId,college,department,year FROM users WHERE role='student' AND email_verified=1 ORDER BY first_name,last_name`);res.json({students});}catch(e){console.error(e);res.status(500).json({message:"Unable to load registered students."});}});
app.get("/api/faculty/events/:eventId/submissions",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const submissions=await all(`SELECT s.id,s.phase_id AS phaseId,p.phase_name AS phaseName,s.student_id AS studentId,u.first_name||' '||u.last_name AS studentName,s.file_name AS fileName,s.file_url AS fileUrl,s.notes,s.submitted_at AS submittedAt FROM event_submissions s JOIN event_phases p ON p.id=s.phase_id JOIN users u ON u.id=s.student_id WHERE s.event_id=? ORDER BY s.submitted_at DESC`,[event.id]);res.json({submissions});}catch(e){res.status(500).json({message:"Unable to load event submissions."});}});
app.get("/api/faculty/events/:eventId/operations",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const [coordinators,phases,submissions,activity,counts]=await Promise.all([
all("SELECT ec.id AS assignmentId,ec.status,ec.assigned_at AS assignedAt,ec.revoked_at AS revokedAt,u.id AS studentId,u.first_name AS firstName,u.last_name AS lastName,u.email,u.student_id AS collegeStudentId,u.department,u.year FROM event_coordinators ec JOIN users u ON u.id=ec.student_id WHERE ec.event_id=? ORDER BY ec.assigned_at DESC",[event.id]),
getEventPhases(event.id),
all("SELECT s.id,s.phase_id AS phaseId,p.phase_name AS phaseName,s.student_id AS studentId,u.first_name||' '||u.last_name AS studentName,s.file_name AS fileName,s.file_url AS fileUrl,s.notes,s.submitted_at AS submittedAt,up.first_name||' '||up.last_name AS uploadedBy FROM event_submissions s JOIN event_phases p ON p.id=s.phase_id JOIN users u ON u.id=s.student_id JOIN users up ON up.id=s.uploaded_by WHERE s.event_id=? ORDER BY s.submitted_at DESC",[event.id]),
all(`SELECT * FROM (SELECT 'Coordinator assigned' AS action,u.first_name||' '||u.last_name AS person,ec.assigned_at AS happenedAt,'Student coordinator access granted' AS detail FROM event_coordinators ec JOIN users u ON u.id=ec.student_id WHERE ec.event_id=? UNION ALL SELECT 'Coordinator access revoked',u.first_name||' '||u.last_name,ec.revoked_at,'Faculty revoked event access' FROM event_coordinators ec JOIN users u ON u.id=ec.student_id WHERE ec.event_id=? AND ec.revoked_at IS NOT NULL UNION ALL SELECT 'Phase updated',p.phase_name,p.updated_at,'Event phase details updated' FROM event_phases p WHERE p.event_id=? UNION ALL SELECT 'Submission received',u.first_name||' '||u.last_name,s.submitted_at,'File: '||s.file_name||' · Phase: '||p.phase_name FROM event_submissions s JOIN users u ON u.id=s.student_id JOIN event_phases p ON p.id=s.phase_id WHERE s.event_id=?) ORDER BY datetime(happenedAt) DESC LIMIT 30`,[event.id,event.id,event.id,event.id]),
get("SELECT (SELECT COUNT(*) FROM event_coordinators WHERE event_id=? AND status='active') AS activeCoordinators,(SELECT COUNT(*) FROM event_submissions WHERE event_id=?) AS submissions,(SELECT COUNT(*) FROM registrations WHERE event_id=?) AS registrations",( [event.id,event.id,event.id] ))
]);res.json({coordinators,phases,submissions,activity,counts});}catch(e){console.error(e);res.status(500).json({message:"Unable to load event operations."});}});
app.get("/api/faculty/events/:eventId/coordinators",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const coordinators=await all(`SELECT ec.id AS assignmentId,ec.status,ec.assigned_at AS assignedAt,u.id AS studentId,u.first_name AS firstName,u.last_name AS lastName,u.email,u.student_id AS collegeStudentId,u.department,u.year FROM event_coordinators ec JOIN users u ON u.id=ec.student_id WHERE ec.event_id=? ORDER BY ec.assigned_at DESC`,[event.id]);res.json({coordinators});}catch(e){console.error(e);res.status(500).json({message:"Unable to load event coordinators."});}});
app.post("/api/faculty/events/:eventId/coordinators",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id,college FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});let studentId=Number(req.body.studentId)||0;let createdCredentials=null;if(req.body.createNew===true){const firstName=String(req.body.firstName||"").trim(),lastName=String(req.body.lastName||"").trim(),email=String(req.body.email||"").trim().toLowerCase(),password=String(req.body.password||"");if(!firstName||!lastName||!studentEmailValid(email)||password.length<8)return res.status(400).json({message:"Enter first name, last name, valid email and a password of at least 8 characters."});const exists=await get("SELECT id FROM users WHERE email=?",[email]);if(exists)return res.status(409).json({message:"This email already has an account. Select the existing registered student instead."});const hash=await bcrypt.hash(password,12);const created=await run(`INSERT INTO users(first_name,last_name,email,student_id,college,department,year,designation,password_hash,role,email_verified) VALUES(?,?,?,?,?,?,?,?,?,'student',1)`,[firstName,lastName,email,String(req.body.studentCode||"").trim()||null,String(req.body.college||event.college).trim()||event.college,String(req.body.department||"").trim()||null,req.body.year?Number(req.body.year):null,"Student Coordinator",hash]);studentId=created.id;createdCredentials={email,password,loginRole:"student"};}else{const student=await get("SELECT id FROM users WHERE id=? AND role='student' AND email_verified=1",[studentId]);if(!student)return res.status(404).json({message:"Choose a verified registered student."});}const existing=await get("SELECT id,status FROM event_coordinators WHERE event_id=? AND student_id=?",[event.id,studentId]);if(existing){await run("UPDATE event_coordinators SET status='active',assigned_by=?,revoked_at=NULL,assigned_at=CURRENT_TIMESTAMP WHERE id=?",[req.user.id,existing.id]);}else await run("INSERT INTO event_coordinators(event_id,student_id,assigned_by,status) VALUES(?,?,?,'active')",[event.id,studentId,req.user.id]);res.status(201).json({message:"Student coordinator access granted.",studentId,createdCredentials});}catch(e){console.error(e);res.status(500).json({message:e.message||"Unable to assign coordinator."});}});
app.delete("/api/faculty/events/:eventId/coordinators/:studentId",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const result=await run("UPDATE event_coordinators SET status='revoked',revoked_at=CURRENT_TIMESTAMP WHERE event_id=? AND student_id=? AND status='active'",[event.id,Number(req.params.studentId)]);if(!result.changes)return res.status(404).json({message:"Active coordinator assignment not found."});res.json({message:"Coordinator access revoked. Event records have been preserved."});}catch(e){console.error(e);res.status(500).json({message:"Unable to revoke coordinator access."});}});
app.get("/api/faculty/events/:eventId/phases",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});res.json({phases:await getEventPhases(event.id)});}catch(e){res.status(500).json({message:"Unable to load event phases."});}});
app.put("/api/faculty/events/:eventId/phases",auth("faculty"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=? AND responsible_faculty_id=?",[Number(req.params.eventId),req.user.id]);if(!event)return res.status(404).json({message:"This event is not assigned to you."});const phases=Array.isArray(req.body.phases)?req.body.phases:[];const normalized=phases.map((x,i)=>({phaseNumber:i+1,phaseName:String(x.phaseName||`Phase ${i+1}`).trim(),description:String(x.description||"").trim(),startDate:x.startDate||null,endDate:x.endDate||null,status:["upcoming","active","completed"].includes(x.status)?x.status:"upcoming",resultPublished:Boolean(x.resultPublished),resultTitle:String(x.resultTitle||"").trim(),resultDetails:String(x.resultDetails||"").trim(),resultUrl:String(x.resultUrl||"").trim()}));await syncEventPhases(event.id,normalized);res.json({message:"Event phases saved.",phases:await getEventPhases(event.id)});}catch(e){console.error(e);res.status(500).json({message:"Unable to save event phases."});}});
app.get("/api/coordinator/workspace",auth("student"),async(req,res)=>{try{const assignments=await all(`SELECT ec.id AS assignmentId,ec.assigned_at AS assignedAt,e.id AS eventId,e.title,e.description,e.date,e.time,e.venue,e.category,e.responsible_faculty_id AS facultyId,(f.first_name||' '||f.last_name) AS facultyName FROM event_coordinators ec JOIN events e ON e.id=ec.event_id LEFT JOIN users f ON f.id=e.responsible_faculty_id WHERE ec.student_id=? AND ec.status='active' ORDER BY e.date`,[req.user.id]);const events=await Promise.all(assignments.map(async a=>({...a,phases:await getEventPhases(a.eventId),submissions:await all(`SELECT s.id,s.phase_id AS phaseId,p.phase_name AS phaseName,s.file_name AS fileName,s.file_url AS fileUrl,s.mime_type AS mimeType,s.notes,s.submitted_at AS submittedAt,u.first_name||' '||u.last_name AS submittedBy FROM event_submissions s JOIN event_phases p ON p.id=s.phase_id JOIN users u ON u.id=s.uploaded_by WHERE s.event_id=? ORDER BY s.submitted_at DESC`,[a.eventId])})));res.json({events});}catch(e){console.error(e);res.status(500).json({message:"Unable to load coordinator workspace."});}});
app.get("/api/coordinator/events/:eventId/phases",auth("student"),async(req,res)=>{try{const event=await coordinatorEventAccess(req.user,req.params.eventId);if(!event||!event.assignmentId)return res.status(403).json({message:"You are not assigned to this event."});res.json({phases:await getEventPhases(event.id)});}catch(e){res.status(500).json({message:"Unable to load phases."});}});
app.put("/api/coordinator/events/:eventId/phases",auth("student"),async(req,res)=>{try{const event=await coordinatorEventAccess(req.user,req.params.eventId);if(!event||!event.assignmentId)return res.status(403).json({message:"You are not assigned to this event."});const phases=Array.isArray(req.body.phases)?req.body.phases:[];const before=await getEventPhases(event.id);const normalized=phases.map((x,i)=>{const old=before.find(p=>Number(p.phaseNumber)===i+1);return {phaseNumber:i+1,phaseName:String(x.phaseName||`Phase ${i+1}`).trim(),description:String(x.description||"").trim(),startDate:x.startDate||null,endDate:x.endDate||null,status:["upcoming","active","completed"].includes(x.status)?x.status:"upcoming",resultPublished:Boolean(old?.resultPublished),resultTitle:old?.resultTitle||"",resultDetails:old?.resultDetails||"",resultUrl:old?.resultUrl||""};});await syncEventPhases(event.id,normalized);res.json({message:"Event phases updated.",phases:await getEventPhases(event.id)});}catch(e){console.error(e);res.status(500).json({message:"Unable to update phases."});}});
app.get("/api/coordinator/events/:eventId/submissions",auth("student"),async(req,res)=>{try{const event=await coordinatorEventAccess(req.user,req.params.eventId);if(!event||!event.assignmentId)return res.status(403).json({message:"You are not assigned to this event."});const submissions=await all(`SELECT s.id,s.phase_id AS phaseId,p.phase_name AS phaseName,s.student_id AS studentId,u.first_name||' '||u.last_name AS studentName,s.file_name AS fileName,s.file_url AS fileUrl,s.notes,s.submitted_at AS submittedAt FROM event_submissions s JOIN event_phases p ON p.id=s.phase_id JOIN users u ON u.id=s.student_id WHERE s.event_id=? ORDER BY s.submitted_at DESC`,[event.id]);res.json({submissions});}catch(e){res.status(500).json({message:"Unable to load submissions."});}});
app.post("/api/student/events/:eventId/phases/:phaseId/submissions",auth("student"),submissionUpload.single("submission"),async(req,res)=>{try{const event=await get("SELECT id FROM events WHERE id=?",[Number(req.params.eventId)]);if(!event)return res.status(404).json({message:"Event not found."});const registration=await get("SELECT id FROM registrations WHERE event_id=? AND student_id=?",[event.id,req.user.id]);if(!registration)return res.status(403).json({message:"Register for this event before submitting work."});const phase=await get("SELECT id FROM event_phases WHERE id=? AND event_id=?",[Number(req.params.phaseId),event.id]);if(!phase)return res.status(404).json({message:"Event phase not found."});if(!req.file)return res.status(400).json({message:"Choose a file to submit."});const fileUrl="/uploads/submissions/"+req.file.filename;await run("INSERT INTO event_submissions(event_id,phase_id,student_id,uploaded_by,file_name,file_url,mime_type,notes) VALUES(?,?,?,?,?,?,?,?)",[event.id,phase.id,req.user.id,req.user.id,req.file.originalname,fileUrl,req.file.mimetype,String(req.body.notes||"").trim()]);res.status(201).json({message:"Submission uploaded successfully.",fileUrl});}catch(e){if(req.file)fs.unlink(req.file.path,()=>{});console.error(e);res.status(500).json({message:"Unable to upload submission."});}});
app.get("/api/health",(req,res)=>res.json({status:"ok",database:"sqlite",otpAuth:true,storage:process.env.UPLOAD_DIR ? "configured" : "local"}));
app.get("/",(req,res)=>res.sendFile(path.join(frontendRoot,"index.html")));

initDatabase().then(()=>app.listen(PORT,"0.0.0.0",()=>console.log(`NXTURE server running on port ${PORT}`))).catch(e=>{console.error("Database initialization failed:",e);process.exit(1);});
