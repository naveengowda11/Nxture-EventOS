# NXTURE EventOS

**A unified campus event management platform for students, faculty, coordinators, and administrators.**

NXTURE EventOS helps colleges publish events, manage registrations, coordinate multi-phase activities, collect participant deliverables, track attendance, issue certificates, and review event outcomes from role-based workspaces.

Initially configured for **ATME College of Engineering**, NXTURE supports college-only, inter-college, and open events.

**Repository:** https://github.com/naveengowda11/Nxture-EventOS  
**Live application:** https://nxture-eventos.onrender.com/

---

## Table of Contents

- [Features](#features)
- [User Roles](#user-roles)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Run Locally](#run-locally)
- [Environment Variables](#environment-variables)
- [Core Workflows](#core-workflows)
- [Deployment and Data Storage](#deployment-and-data-storage)
- [Important Security and Operations Notes](#important-security-and-operations-notes)
- [Contributors](#contributors)
- [Support](#support)

## Features

### Student workspace

- Register and sign in using email OTP verification.
- Discover published events and review eligibility, schedules, rules, prizes, fees, and participation scope.
- Register for individual or team-based events.
- Create a team as captain and invite existing registered student accounts.
- Accept or decline team invitations.
- View registered events and coordinator-published phase instructions, requirements, and deadlines.
- Submit phase-wise deliverables for individual events; the team captain submits deliverables for team events.
- Review submission history, resubmissions, evaluation status, marks, and faculty feedback where available.
- Track registration/payment-reference status, notifications, attendance, and certificates.
- View published event updates, results, and gallery photos.

### Team registration and submissions

- Admins configure an event as individual or team-based and set the maximum team size.
- Team size includes the captain. For example, a team size of four means **one captain plus three members**.
- Team members must have existing eligible student accounts.
- Invitations and event eligibility are validated by the backend.
- Accepted team members receive their own event registration records.
- Teams are locked according to the event registration workflow.
- Captains submit phase deliverables; team members can view the team's submission history.
- Submission versions and evaluation information are retained for review.

### Faculty workspace

- View assigned events, registered participants, and event activity.
- Assign and manage event-scoped student coordinators.
- Publish and update event phases, instructions, requirements, and deadlines.
- Review participant and team phase submissions, including uploaded files and submission history.
- Evaluate team phase submissions with marks and remarks.
- Monitor team rosters, progress, and submission status.
- Manage attendance and certificate issuance for assigned events.
- Access event reports and relevant event records.

### Student coordinator workspace

- Access only events for which the coordinator has an active assignment.
- Help manage event phases and publish participant-facing phase updates.
- View team rosters and phase-wise participant submissions for assigned events.
- Review progress and submission status.
- Coordinator access is operational and read-only for faculty-controlled evaluations.

### Admin workspace

- Create and manage events and faculty accounts.
- Assign faculty to events and manage event publication.
- Configure individual/team registration and maximum team size.
- Review student, faculty, event, and registration records.
- Review payment transaction/UTR references and update payment status.
- View team registrations and final-phase deliverables; intermediate team submissions remain in the faculty/coordinator workflow.
- Review student feedback.
- Access event reports and platform-level information.

### Attendance, certificates, gallery, and reports

- QR-based attendance check-in through the faculty workflow.
- Certificate record creation and PDF certificate generation.
- Public certificate verification using a unique verification code.
- Event gallery management with role-based permissions.
- Downloadable event PDF reports generated from application records.
- AI-assisted PDF/Word report generation when the configured AI service is available.

### AI assistant and notifications

- In-app notifications for relevant student updates.
- NXTURE AI Assistant for questions grounded in authorized application/event information.
- AI-assisted event report generation using event records, subject to configured API availability.

## User Roles

| Role | Main responsibilities |
|---|---|
| **Student** | Discover/register for events, join teams, submit phase deliverables, and view updates, evaluations, attendance, and certificates. |
| **Student Coordinator** | Manage phases and monitor participant/team progress for an assigned event. |
| **Faculty** | Supervise assigned events, assign coordinators, review submissions, evaluate deliverables, manage attendance, and issue certificates. |
| **Admin** | Manage events, faculty, registrations, team settings, payment references, student feedback, and final event deliverables. |

Backend authentication and role/assignment checks protect restricted operations.

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, Express.js |
| Database | SQLite |
| Authentication | JWT, bcryptjs, email OTP |
| Email | Nodemailer |
| File uploads | Multer |
| QR codes | qrcode |
| Reports | PDFKit, docx |
| AI integration | OpenAI-compatible Chat Completions API |

The Express server serves the frontend and backend API from the same application. The frontend does not require a separate framework build step.

## Project Structure

```text
Nxture-EventOS/
├── index.html
├── login.html
├── signup.html
├── student-dashboard.html
├── faculty-dashboard.html
├── coordinator-dashboard.html
├── admin-dashboard.html
├── certificate-verify.html
├── css/
├── js/
├── uploads/                 # Runtime uploads; do not commit user files
├── render.yaml
└── backend/
    ├── package.json
    ├── server.js
    ├── create-admin.js
    └── README.md
```

The SQLite database and uploaded files are runtime data. They should not be treated as source-code assets or committed to the repository.

## Run Locally

### Prerequisites

- Node.js (LTS recommended)
- npm
- Git

### 1. Clone the repository

```bash
git clone https://github.com/naveengowda11/Nxture-EventOS.git
cd Nxture-EventOS
```

### 2. Install backend dependencies

```bash
cd backend
npm install
```

### 3. Configure environment variables

Create a `.env` file inside `backend/`. See [Environment Variables](#environment-variables).

### 4. Create an administrator account

For local development:

```bash
node create-admin.js
```

### 5. Start the server

```bash
npm start
```

For development:

```bash
npm run dev
```

Open **http://localhost:5000** in your browser.

## Environment Variables

Example `backend/.env`:

```env
PORT=5000
JWT_SECRET=replace_with_a_long_random_secret
EMAIL_SERVICE=gmail
EMAIL_USER=your_email_address
EMAIL_PASS=your_email_app_password
AI_API_KEY=your_ai_provider_api_key
AI_MODEL=your_available_gemini_model
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
```

| Variable | Purpose |
|---|---|
| `PORT` | HTTP server port; defaults to `5000`. |
| `JWT_SECRET` | Private secret used to sign authentication tokens. |
| `EMAIL_SERVICE` | Nodemailer email service configuration. |
| `EMAIL_USER` | Sender email account. |
| `EMAIL_PASS` | Sender email credential/app password. |
| `AI_API_KEY` | API key for AI chat and AI-assisted reports. |
| `AI_MODEL` | Model identifier supported by the configured provider. |
| `AI_BASE_URL` | OpenAI-compatible API base URL for the AI provider. |
| `BOOTSTRAP_ADMIN_FIRST_NAME` | Optional first-admin bootstrap setting for a fresh deployment. |
| `BOOTSTRAP_ADMIN_LAST_NAME` | Optional first-admin bootstrap setting for a fresh deployment. |
| `BOOTSTRAP_ADMIN_EMAIL` | Optional first-admin email for a fresh deployment. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Optional first-admin password for a fresh deployment. |
| `BOOTSTRAP_ADMIN_COLLEGE` | Optional college name for the initial admin. |

For a first Render deployment, the optional `BOOTSTRAP_ADMIN_*` values can create the first administrator when the database has no admin. Remove the bootstrap credentials after successful account creation. Existing admin accounts should not be overwritten.

Keep secrets in local environment files or hosting-provider environment settings. Never commit credentials or real user data.

## Core Workflows

### Event publication and registration

1. Admin creates an event and configures its schedule, eligibility, participation scope, registration window, fee, and other details.
2. Admin selects individual or team-based registration.
3. The event is published.
4. Eligible students discover the event and register.

### Team registration

1. A student creates a team as captain for a team-based event.
2. The captain searches for existing eligible student accounts and sends invitations.
3. Invited students accept or decline.
4. The backend validates team size, event eligibility, and duplicate event membership.
5. The captain and accepted members receive their event registration records.

The configured team size includes the captain.

### Event phases and participant submissions

1. Faculty or an assigned coordinator creates/updates event phases, instructions, requirements, and deadlines.
2. Phase information is displayed in the registered participant's **My Event Tasks** area.
3. Individual participants submit their own deliverables.
4. For team events, the team captain submits deliverables on behalf of the team.
5. Participants can review submission history and available evaluation feedback.

### Faculty review and evaluation

1. Faculty reviews phase submissions, files, timestamps, team rosters, and progress.
2. Faculty records marks and evaluation remarks where applicable.
3. Coordinators can monitor submissions but do not replace faculty evaluation authority.
4. Students can view available evaluation results and feedback in their workspace.

### Attendance, certificates, and reports

1. Faculty records attendance using the assigned event workflow and QR check-in where applicable.
2. Faculty issues certificate records.
3. Participants can access certificate information and verify certificates using the verification page.
4. Authorized admins and assigned faculty can download event reports. AI-generated reports require valid AI service configuration.

## Deployment and Data Storage

The repository includes a Render Blueprint in `render.yaml`. The application can be deployed as a Node.js web service connected to this repository.

### Important: current database and file storage

- The current application version uses **SQLite**. It has **not yet been migrated to Supabase PostgreSQL**.
- Uploaded event files and media are stored on the server filesystem unless a separate object-storage integration is configured.
- Render Free web services use an **ephemeral filesystem**. SQLite database files and locally uploaded files can be lost when the service restarts, is redeployed, or its instance is replaced.
- A custom domain does not provide database or file storage.
- For durable production data, use persistent storage or migrate the database to a managed database such as Supabase PostgreSQL, and use durable object storage for uploaded files.
- The planned SQLite-to-Supabase migration is a separate task and should be developed on its own feature branch. Do not assume it is already implemented.

Before deploying a new version, back up the database and important uploaded files. Do not rely on a Git repository copy of a database as a production backup.

### Custom domain

A custom domain can be connected through the hosting provider's domain settings and DNS records. The domain registrar and hosting provider are separate services. Subdomains can point to separate application deployments when configured in DNS and the respective hosting providers.

## Important Security and Operations Notes

- Paid-event registration records a payment QR/transaction reference; it is not an integrated payment gateway and does not automatically verify bank transfers.
- Email OTP delivery depends on valid email-provider credentials and hosting-provider network support.
- AI chat and AI-generated reports depend on valid provider credentials, model availability, and usage limits.
- Protect JWT secrets, email credentials, AI keys, and bootstrap administrator credentials.
- Use HTTPS for public deployments.
- Back up the database and uploaded files before migrations or major deployments.
- Do not commit `.env`, database files containing user data, or private uploads.

## Contributors

### Naveen Kumar B
**Developer** · Computer Science & Engineering (Data Science)  
ATME College of Engineering, Mysore

### Yashwin Gowda K
**Co-Developer** · Computer Science & Engineering (Data Science)  
ATME College of Engineering, Mysore

Both contributors work across product planning, UI/UX, frontend and backend development, database design, integration, and testing.

## Support

**Email:** [help.nexture@gmail.com](mailto:help.nexture@gmail.com)

## Repository

[github.com/naveengowda11/Nxture-EventOS](https://github.com/naveengowda11/Nxture-EventOS)
