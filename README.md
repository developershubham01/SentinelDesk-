# SentinelDesk — AI-Powered Cyber Threat Detection & Log Analysis Platform

SentinelDesk ek local cybersecurity monitoring project hai. Server, network aur application events ek common JSON format mein aate hain. Analyst dashboard par event history search kar sakta hai, suspicious IP inspect kar sakta hai aur incident evidence Markdown mein download kar sakta hai.

## Quick demo on Windows

Docker Desktop start karo. Extracted project folder mein PowerShell se neeche wali command run karo. Launcher credentials prepare karta hai, services build/start karta hai aur 26 synthetic logs submit karta hai. Har run dashboard mein ek aur sample batch add karta hai.

~~~powershell
powershell -ExecutionPolicy Bypass -File .\start-demo.ps1
~~~

## 1. Windows par run kaise karein

Docker Desktop start karo aur Linux containers enable rakho. First build ke liye internet chahiye. Elasticsearch aur Kafka ke liye Docker ko several GB memory available honi chahiye. ZIP extract karke us folder mein PowerShell kholo jahan `compose.yaml` hai. Host machine par Python, Node ya pip install karna zaroori nahi hai.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
docker compose up --build -d
docker compose ps
docker compose logs --tail 30 worker
```

Setup script random credentials ke saath local `.env` banata hai. Dobara run karne par existing credentials preserve hote hain. API aur search worker ko pehli baar ready hone mein time lag sakta hai.

| Service | Open locally | Purpose |
|---|---|---|
| Analyst dashboard | http://localhost:8080 | Live overview, history, log explorer, report download |
| FastAPI docs | http://localhost:8000/docs | Request schemas aur interactive API |
| API status | http://localhost:8000/health | API process check |
| Demo email inbox | http://localhost:8025 | High aur critical alerts ke emails |

If port 8000 is occupied, set `API_PORT` to a free host port in `.env`, then run `docker compose up -d`. Direct API URLs use that port; the dashboard and its `/api/` proxy stay at port 8080.

Dashboard unlock karne ke liye sirf viewer key copy karo. Yeh PowerShell command clipboard mein value copy karti hai.

```powershell
((Get-Content .env | Where-Object { $_ -like 'VIEW_KEY=*' }) -split '=', 2)[1] | Set-Clipboard
```

## 2. Pehla end-to-end demo

1. Dashboard open karke viewer key paste karo. Naye installation par counts zero dikhte hain.
2. Project directory mein `docker compose exec api python demo.py` run karo. Script 15 routine events aur ek IP se 11 synthetic failed-login records submit karti hai. Yeh records generate karne ke liye kisi real account ya network ko probe nahi kiya jata.
3. Terminal ki last line se burst IP copy karo. Dashboard har 3 seconds par refresh hota hai. **High-risk source IPs** mein IP par click karo, ya **Exact IP** mein paste karo.
4. **Severity → critical** choose karo aur **Inspect** kholo. Tenth failure par five-minute count kam se kam 10 aur severity critical honi chahiye. **Download report (.md)** se evidence save karo.
5. Demo inbox mein matching IP aur event ID dekho. High aur critical events ke liye individual email banta hai. Local Mailpit mailbox use hota hai, so Gmail account ki zaroorat nahi hai.

**Interview demo:** pehle baseline traffic dikhao, phir burst run karo. Ek event ko broker acknowledgement se search index aur incident report tak trace karo. Search indexing aur cache refresh ki wajah se screen ke alag panels kuch seconds ke difference se update ho sakte hain.

## 3. System kaise kaam karta hai

```mermaid
flowchart TD
  Input["JSON log producers"] --> API["FastAPI ingestion"]
  API --> Kafka["Kafka event topic"]
  Kafka --> Worker["Python detection worker"]
  Worker --> PG["PostgreSQL evidence"]
  Worker --> ES["Elasticsearch log index"]
  Worker --> Mail["SMTP alert inbox"]
  UI["React dashboard"] --> Read["FastAPI analyst endpoints"]
  Read --> ES
  Read --> PG
  Read --> Redis["Redis summary cache"]
```

| Component | Responsibility |
|---|---|
| FastAPI ingestion | Sensor key check, schema validation, Kafka publish. Broker acknowledgement milne par HTTP 202 return hota hai. |
| Apache Kafka | Events buffer karta hai. IP message key hai. Consumer group last committed offset se restart karta hai. |
| Python worker | Existing event ID check, rolling count, model inference, evidence persistence, indexing aur alert delivery. |
| PostgreSQL | Canonical event, IP/time lookup, detection evidence aur email-delivery state store karta hai. |
| Elasticsearch | Text search, exact IP, severity, source, time window, sorting aur pagination. Document ID source event UUID hai. |
| Redis | Historical summary ko 3 seconds cache karta hai. Redis unavailable hone par summary PostgreSQL se milti hai. |
| React + Nginx | Same-origin dashboard, hourly flagged-event history, IP drill-down, filters aur evidence inspection. |
| Docker Compose | Single-machine deployment, process restart aur persistent Kafka, PostgreSQL, Elasticsearch volumes. |

## 4. Detection logic

Har normalized event ke liye worker same IP ke stored failed-login events ko event timestamp se pichhle 5 minutes tak count karta hai. Current failed login bhi count mein include hota hai. Timestamps UTC mein normalize hote hain. Source IP context shared networks mein multiple users ko represent kar sakta hai.

| Signal | Implementation | Analyst ka interpretation |
|---|---|---|
| Rolling failures | 5+ failures → minimum high, 10+ → critical | Authentication activity investigate karo. Window ke andar isi IP ki doosri activity bhi elevated ho sakti hai. |
| Isolation Forest | Seeded benign synthetic baseline. Negative decision score → minimum medium | Feature combination training baseline se unusual hai. |
| Random Forest | Synthetic labels se low/medium/high/critical rank predict karta hai | Illustrative classification. Training labels failure count aur transfer size se generate hote hain. |
| Final severity | Model rank aur applicable rule floors mein highest level | Inspect view mein score, count aur reasons available hain. |
| Suspicious IP list | Selected window ke high/critical events IP-wise aggregate hote hain | Sabse zyada flagged activity wale top 5 IPs. External reputation feed use nahi hota. |

Features hain capped failure count, log-transformed bytes sent aur failed-login indicator. Models worker startup par fixed seed se train hote hain. Synthetic labels par training se real-world accuracy establish nahi hoti. Real deployment ke liye labeled historical data, time-based holdout, per-class precision/recall aur false-positive review chahiye. Late-arriving events earlier decisions ko retroactively recalculate nahi karte.

## 5. API aur log ingestion

| Method | Path | Authentication | Result |
|---|---|---|---|
| GET | /health | Public local endpoint | API process status |
| POST | /events | API_KEY | 202 + queued UUID |
| GET | /logs | VIEW_KEY | Filtered log documents |
| GET | /summary?hours=24 | VIEW_KEY | Severity counts, hourly activity, top IPs |
| GET | /reports/{event_id} | VIEW_KEY | Generated Markdown evidence report |

Protected calls mein `X-API-Key` request header bhejo. Sensor aur viewer ki keys alag hain. Log search mein `q` message text ke liye, `ip` exact address ke liye aur `source`, `severity`, `hours`, `offset`, `limit` filtering/pagination ke liye hain. Time window 1–720 hours hai. Page size maximum 100 hai. Dashboard ka analysis window overview aur explorer dono par apply hota hai. Baaki filters sirf explorer par apply hote hain.

PowerShell se apna pehla application event bhejo:

```powershell
$sensorKey = ((Get-Content .env | Where-Object { $_ -like 'API_KEY=*' }) -split '=', 2)[1]
$sample = @{
  id = [guid]::NewGuid().ToString()
  timestamp = [DateTimeOffset]::UtcNow.ToString('o')
  source = 'application'
  action = 'request'
  outcome = 'success'
  ip = '192.0.2.31'
  bytes_sent = 4800
  message = 'Demo application served a request'
} | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri http://localhost:8000/events -Headers @{'X-API-Key'=$sensorKey} -ContentType application/json -Body $sample
```

**Input contract.** Required fields: unique UUID, timezone-aware timestamp, source, action, outcome, valid IPv4/IPv6 address and a 1–1024 character message. `bytes_sent` optional hai, default 0. Sources: server/network/application. Actions: login/connection/request/system. Outcomes: success/failure/info. Auth count sirf login + failure se badhta hai. Schema unknown fields aur 2 minutes se zyada future timestamps reject karta hai.

**File ingestion.** Har line mein same schema ka ek JSON object rakho. Existing server logs ko parser ya collector se is schema mein map karo. Package normalized JSONL read karta hai. PowerShell mein:

```powershell
$sample | Set-Content -Encoding ascii example.jsonl
Get-Content example.jsonl | docker compose exec -T api python import_logs.py
```

Producer retry kare to same UUID aur payload preserve karo. Smoke test isi replay behavior ko check karta hai. Same UUID dobara bhejne par pehla stored event authoritative rehta hai. File import error par line number print karke stop hota hai.

## 6. Persistence aur delivery behavior

Worker PostgreSQL commit ke baad Elasticsearch upsert karta hai. Eligible event ke liye SMTP accept hone ke baad emailed flag save hota hai. Sab steps successful hone par Kafka offset commit hota hai. Worker crash ke baad replay stored event reuse karta hai. Isse failed-login counting aur index records duplicate nahi hote. SMTP accept aur database flag commit ke beech crash ho to email repeat ho sakta hai. Message-ID mein original event UUID available hai.

Demo mein ek consumer process aur ek broker hai. Search ya SMTP unavailable ho to processing pause/retry hoti hai. Dashboard ke liye hourly buckets sirf activity wale hours dikhate hain. Model-generated alert kisi user ya IP ko automatically block nahi karta. Persistent local records ke liye retention cleanup configured nahi hai.

## 7. Verification aur troubleshooting

```powershell
docker compose config --quiet
docker compose exec api python -m unittest -v test_detection
docker compose exec api python smoke.py
```

Unit tests normal profile, fifth failure aur tenth failure ke decisions check karte hain. Integration smoke test unique documentation IPv6 address se 10 synthetic failures aur ek replay submit karta hai. Test API access control, 10 indexed documents, critical verdict, rolling count aur Markdown report check karta hai. Email ke liye Mailpit mein same incident inspect karo. Tests aur demos local dashboard history mein appear honge.

| Symptom | Check aur recovery |
|---|---|
| Docker pipe/daemon error | Docker Desktop running aur Linux engine ready hai ya nahi dekho. `docker info` verify karo. |
| Required variable missing | Project directory mein setup.ps1 run karo aur wahin se Compose start karo. |
| 401 in dashboard | Lock console, phir VIEW_KEY paste karo. Ingestion ke liye API_KEY use hoti hai. |
| 202 mila, logs abhi empty | `docker compose logs --tail 80 worker kafka search` dekho. Worker startup, model training aur search refresh complete hone do. |
| Search service exits | Docker memory allocation aur Elasticsearch startup message check karo. Host-specific bootstrap errors log mein aate hain. |
| No email visible | Mailpit UI open karo, high/critical event verify karo aur worker/mail service logs dekho. |
| Old imported event missing | Analysis window badhao. Dashboard past 30 days tak query karta hai. |
| Port already in use | Compose ke host-side published port ko free port se replace karo. Browser URL bhi update karo. |

Stop karne ke liye `docker compose down`. Next run ke liye `docker compose up -d`. Named volumes preserve hote hain. Database volume ke saath initial DB_PASSWORD preserve rakho.

## 8. Source map

| File | Kahan change karein |
|---|---|
| backend/common.py | Event schema, DB schema aur indexes |
| backend/api.py | Sensor/analyst endpoints, Kafka producer, search queries, summaries, reports |
| backend/detection.py | Feature engineering, synthetic model training, severity rules |
| backend/worker.py | Consumption, persistence, indexing, SMTP, commit order |
| backend/demo.py / import_logs.py | Synthetic demo generator aur JSONL import |
| backend/test_detection.py / smoke.py | Model unit checks aur running-stack integration check |
| frontend/src.jsx / style.css | Analyst sign-in, polling, historical view, filters, reports |
| frontend/nginx.conf | Dashboard se API reverse proxy |
| compose.yaml / setup.ps1 | Service topology aur local credential setup |

## 9. Resume aur interview

**Project title:** AI-Powered Cyber Threat Detection & Log Analysis Platform — SentinelDesk

- Built a Docker-based monitoring pipeline with FastAPI, Kafka, PostgreSQL and Elasticsearch to ingest, classify and search security events.
- Combined rolling authentication-failure rules with Isolation Forest anomaly scoring and a Random Forest severity classifier trained on synthetic data.
- Developed a React analyst console with IP drill-down, historical trends, automated SMTP alerts and downloadable incident reports.

**Interview question — Kafka kyun?** API broker acknowledgement ke baad response de sakta hai. Detection aur indexing consumer independently process karta hai. Consumer downtime mein retained events replay ho sakte hain.

**Interview question — Elasticsearch aur PostgreSQL dono kyun?** PostgreSQL event identity, transactional evidence aur alert status maintain karta hai. Elasticsearch text aur field-based search serve karta hai.

**Interview question — production mein kya badlega?** Real collector integrations, service authentication/TLS, analyst roles, labeled evaluation data, retention, dead-letter handling aur independent notification retries add karunga. Is version mein host ports loopback par bound hain aur internal services local Compose network ke liye configured hain.
