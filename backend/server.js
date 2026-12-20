const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'citizens.json');

// Mock data to initialize citizens.json if it doesn't exist
const INITIAL_MOCK_DATA = [
    {
        id: "citizen-1",
        nameBn: "মোঃ আব্দুর রহমান",
        nameEn: "Md. Abdur Rahman",
        fatherName: "মৃত আবুল কাশেম",
        motherName: "রাহেলা বেগম",
        nid: "5509876543",
        birthReg: "19855509876543210",
        mobile: "01712345678",
        dob: "1985-04-12",
        gender: "পুরুষ",
        bloodGroup: "A+",
        ward: "৩",
        village: "উত্তরপাড়া",
        holding: "১৪৫/ক",
        occupation: "কৃষিজীবী",
        maritalStatus: "বিবাহিত",
        familyHead: "মৃত আবুল কাশেম",
        socialWelfare: "বয়স্ক ভাতা"
    },
    {
        id: "citizen-2",
        nameBn: "মোসাম্মৎ মরিয়ম বেগম",
        nameEn: "Most. Marium Begum",
        fatherName: "মোঃ ইউনুস আলী",
        motherName: "আমেনা খাতুন",
        nid: "1234567890",
        birthReg: "19901234567890123",
        mobile: "01823456789",
        dob: "1990-08-24",
        gender: "মহিলা",
        bloodGroup: "O+",
        ward: "৫",
        village: "মধ্যগ্রাম",
        holding: "১২",
        occupation: "গৃহিণী",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ ইউনুস আলী",
        socialWelfare: "None"
    }
];

// Helper to write JSON safely
function writeDataFile(data, callback) {
    fs.writeFile(DATA_FILE, JSON.stringify(data, null, 4), 'utf8', (err) => {
        callback(err);
    });
}

// Helper to read JSON safely
function readDataFile(callback) {
    fs.exists(DATA_FILE, (exists) => {
        if (!exists) {
            // Write mock data first
            writeDataFile(INITIAL_MOCK_DATA, (err) => {
                if (err) return callback(err, null);
                callback(null, INITIAL_MOCK_DATA);
            });
        } else {
            fs.readFile(DATA_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    const parsed = JSON.parse(content);
                    const updated = parsed.map(c => {
                        if (c.approved === undefined) {
                            c.approved = true;
                        }
                        return c;
                    });
                    callback(null, updated);
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const USERS_FILE = path.join(__dirname, 'users.json');

const DEFAULT_USERS = [
    { id: "user-1", username: "admin", password: "admin123", name: "ইউনিয়ন সচিব", role: "admin" },
    { id: "user-2", username: "staff", password: "staff123", name: "ইউনিয়ন সহকারী", role: "staff" }
];

function writeUsersFile(users, callback) {
    fs.writeFile(USERS_FILE, JSON.stringify(users, null, 4), 'utf8', callback);
}

function readUsersFile(callback) {
    fs.exists(USERS_FILE, (exists) => {
        if (!exists) {
            writeUsersFile(DEFAULT_USERS, (err) => {
                if (err) return callback(err, null);
                callback(null, DEFAULT_USERS);
            });
        } else {
            fs.readFile(USERS_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    callback(null, JSON.parse(content));
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const SMS_LOGS_FILE = path.join(__dirname, 'sms_logs.json');

function writeSMSLogsFile(logs, callback) {
    fs.writeFile(SMS_LOGS_FILE, JSON.stringify(logs, null, 4), 'utf8', callback);
}

function readSMSLogsFile(callback) {
    fs.exists(SMS_LOGS_FILE, (exists) => {
        if (!exists) {
            writeSMSLogsFile([], (err) => {
                if (err) return callback(err, null);
                callback(null, []);
            });
        } else {
            fs.readFile(SMS_LOGS_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    callback(null, JSON.parse(content));
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml'
};

function parseCookies(cookieHeader) {
    const list = {};
    if (!cookieHeader) return list;
    cookieHeader.split(';').forEach(cookie => {
        const parts = cookie.split('=');
        const name = parts.shift().trim();
        const val = parts.join('=');
        list[name] = decodeURIComponent(val);
    });
    return list;
}

function getCookieAttrs(req) {
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
    return isHttps
        ? 'Path=/; HttpOnly; SameSite=None; Secure'
        : 'Path=/; HttpOnly; SameSite=Lax';
}

const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-session-role');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const cookies = parseCookies(req.headers.cookie);

    // Get current session role (check cookie or custom header fallback)
    const sessionRole = cookies.session_role || req.headers['x-session-role'] || '';
    const sessionCitizenId = cookies.session_citizen_id || '';

    // 1. API: Admin Login
    if (pathname === '/api/admin/login' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => {
            try {
                const { username, password } = JSON.parse(body);
                readUsersFile((err, users) => {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "Database error" }));
                        return;
                    }

                    const user = users.find(u => u.username === username && u.password === password);
                    if (user) {
                        res.writeHead(200, {
                            'Content-Type': 'application/json',
                            'Set-Cookie': `session_role=${encodeURIComponent(user.role)}; ${getCookieAttrs(req)}`
                        });
                        res.end(JSON.stringify({ success: true, role: user.role, name: user.name }));
                    } else {
                        res.writeHead(401, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "ভুল ইউজারনেম অথবা পাসওয়ার্ড!" }));
                    }
                });
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid JSON input" }));
            }
        });
        return;
    }

    // 1b. API: Get all users/staff (Admin only)
    if (pathname === '/api/users' && req.method === 'GET') {
        if (sessionRole !== 'admin') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        readUsersFile((err, users) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Database error" }));
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(users));
            }
        });
        return;
    }

    // 1c. API: Save all users/staff (Admin only)
    if (pathname === '/api/users' && req.method === 'POST') {
        if (sessionRole !== 'admin') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => {
            try {
                const incomingUsers = JSON.parse(body);
                if (!Array.isArray(incomingUsers)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "Invalid users format" }));
                    return;
                }

                writeUsersFile(incomingUsers, (err) => {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "Database save error" }));
                    } else {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true, count: incomingUsers.length }));
                    }
                });
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid JSON" }));
            }
        });
        return;
    }

    // 2. API: Citizen Login
    if (pathname === '/api/citizen/login' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => {
            try {
                const { mobile, credential } = JSON.parse(body);
                readDataFile((err, citizens) => {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "Database error" }));
                        return;
                    }

                    const citizen = citizens.find(c => 
                        c.mobile === mobile && 
                        (c.nid === credential || c.birthReg === credential)
                    );

                    if (citizen) {
                        const cookieAttrs = getCookieAttrs(req);
                        res.writeHead(200, {
                            'Content-Type': 'application/json',
                            'Set-Cookie': [
                                `session_role=citizen; ${cookieAttrs}`,
                                `session_citizen_id=${encodeURIComponent(citizen.id)}; ${cookieAttrs}`
                            ]
                        });
                        res.end(JSON.stringify({ success: true, citizenId: citizen.id }));
                    } else {
                        res.writeHead(401, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "ভুল মোবাইল নম্বর অথবা এনআইডি/জন্ম নিবন্ধন নম্বর!" }));
                    }
                });
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid JSON input" }));
            }
        });
        return;
    }

    // 3. API: Admin/Citizen Logout
    if (pathname === '/api/admin/logout' || pathname === '/api/citizen/logout') {
        const clearAttrs = `${getCookieAttrs(req)}; Max-Age=0`;
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Set-Cookie': [
                `session_role=; ${clearAttrs}`,
                `session_citizen_id=; ${clearAttrs}`
            ]
        });
        res.end(JSON.stringify({ success: true }));
        return;
    }

    // 4. API: Public Live Stats Count
    if (pathname === '/api/stats' && req.method === 'GET') {
        readDataFile((err, citizens) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Database error" }));
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ count: citizens.length }));
            }
        });
        return;
    }

    // 5. API: Specific Citizen Profile Detail
    if (pathname === '/api/citizen/profile' && req.method === 'GET') {
        const id = parsedUrl.searchParams.get('id');
        if (!id) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "ID missing" }));
            return;
        }

        // Authorization check: Admin, Staff, or the Citizen themselves
        const isAuthorized = (sessionRole === 'admin' || sessionRole === 'staff' || (sessionRole === 'citizen' && sessionCitizenId === id));
        if (!isAuthorized) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        readDataFile((err, citizens) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Database error" }));
                return;
            }
            const citizen = citizens.find(c => c.id === id);
            if (citizen) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(citizen));
            } else {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "নাগরিক পাওয়া যায়নি" }));
            }
        });
        return;
    }

    // 6. API: Get all citizens (Admin & Staff only)
    if (pathname === '/api/citizens' && req.method === 'GET') {
        if (sessionRole !== 'admin' && sessionRole !== 'staff') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        readDataFile((err, data) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Database error" }));
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(data));
            }
        });
        return;
    }

    // 7. API: Save all citizens (Admin or Staff)
    if (pathname === '/api/citizens' && req.method === 'POST') {
        if (sessionRole !== 'admin' && sessionRole !== 'staff') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => {
            try {
                const incomingData = JSON.parse(body);
                if (!Array.isArray(incomingData)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "Invalid data format" }));
                    return;
                }

                readDataFile((err, existingData) => {
                    if (err) existingData = [];
                    
                    const finalData = incomingData.map(citizen => {
                        const existing = existingData.find(c => c.id === citizen.id);
                        
                        if (sessionRole === 'staff') {
                            if (!existing) {
                                // New record by staff: must be pending (approved = false)
                                citizen.approved = false;
                            } else {
                                // Existing record: if staff edited it, did they change anything besides approved?
                                // If they changed significant fields, set approved = false.
                                // If it was already unapproved, it remains unapproved.
                                let hasChanged = false;
                                for (const key in citizen) {
                                    if (key !== 'approved' && citizen[key] !== existing[key]) {
                                        hasChanged = true;
                                        break;
                                    }
                                }
                                if (hasChanged || !existing.approved) {
                                    citizen.approved = false;
                                } else {
                                    citizen.approved = true; // keep approved if nothing was changed
                                }
                            }
                        } else if (sessionRole === 'admin') {
                            // Admin can set approved: true/false. If not specified, default to true.
                            if (citizen.approved === undefined) {
                                citizen.approved = true;
                            }
                        }
                        return citizen;
                    });

                    writeDataFile(finalData, (err) => {
                        if (err) {
                            res.writeHead(500, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ error: "Database save error" }));
                        } else {
                            res.writeHead(200, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: true, count: finalData.length }));
                        }
                    });
                });
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid JSON" }));
            }
        });
        return;
    }

    // 8. API: Send Bulk SMS to Citizens
    if (pathname === '/api/send-sms' && req.method === 'POST') {
        if (sessionRole !== 'admin' && sessionRole !== 'staff') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => {
            try {
                const { messageTemplate } = JSON.parse(body);
                if (!messageTemplate) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "Message template is required" }));
                    return;
                }

                readDataFile((err, citizens) => {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: "Database error reading citizens" }));
                        return;
                    }

                    const activeCitizens = citizens.filter(c => c.mobile && c.approved !== false);
                    const timestamp = new Date().toISOString();
                    const newLogs = [];

                    activeCitizens.forEach(citizen => {
                        const msgText = messageTemplate.replace(/{name}/g, citizen.nameBn || citizen.nameEn || '');
                        newLogs.push({
                            id: `sms-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                            citizenId: citizen.id,
                            recipientName: citizen.nameBn,
                            mobile: citizen.mobile,
                            message: msgText,
                            status: "Sent",
                            timestamp: timestamp
                        });
                    });

                    readSMSLogsFile((err, existingLogs) => {
                        if (err) existingLogs = [];
                        const updatedLogs = [...newLogs, ...existingLogs];
                        writeSMSLogsFile(updatedLogs, (err) => {
                            if (err) {
                                res.writeHead(500, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ error: "Database save error for SMS logs" }));
                            } else {
                                res.writeHead(200, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ success: true, count: newLogs.length, logs: newLogs }));
                            }
                        });
                    });
                });
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid JSON" }));
            }
        });
        return;
    }

    // 9. API: Get SMS Logs
    if (pathname === '/api/sms-logs' && req.method === 'GET') {
        if (sessionRole !== 'admin' && sessionRole !== 'staff') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }

        readSMSLogsFile((err, logs) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Database error reading logs" }));
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(logs));
            }
        });
        return;
    }

    // Static File Server
    let filePath = pathname === '/' ? '/index.html' : pathname;
    const extname = path.extname(filePath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    const frontendDir = path.join(__dirname, '..', 'frontend');
    const rootDir = path.join(__dirname, '..');
    const backendDir = __dirname;

    // Strip "/frontend" prefix
    let mappedPath = filePath;
    if (filePath.startsWith('/frontend/')) {
        mappedPath = filePath.substring(9);
    }

    // Direct redirection for /dashboard.html, /citizen_list.html, /admin_profile.html, or /send_sms.html if not authorized
    if (mappedPath === '/dashboard.html' || mappedPath === '/citizen_list.html' || mappedPath === '/admin_profile.html' || mappedPath === '/send_sms.html') {
        if (sessionRole !== 'admin' && (sessionRole !== 'staff' || mappedPath === '/admin_profile.html')) {
            // Note: only admin can access admin_profile.html
            if (mappedPath === '/admin_profile.html' && sessionRole !== 'admin') {
                res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end('<h1>অনাধিকার প্রবেশ নিষিদ্ধ</h1><p>শুধুমাত্র ইউনিয়ন সচিব (অ্যাডমিন) এই পেজটি অ্যাক্সেস করতে পারেন।</p>');
                return;
            }
            res.writeHead(302, { 'Location': '/frontend/admin_login.html' });
            res.end();
            return;
        }
        
        // Serve from backend/ directory if authorized
        const fullPath = path.join(backendDir, mappedPath.substring(1));
        fs.readFile(fullPath, (err, content) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('ফাইলটি পাওয়া যায়নি');
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(content);
            }
        });
        return;
    }

    // Serve other assets
    let fullPath;
    if (filePath === '/index.html') {
        fullPath = path.join(rootDir, 'index.html');
    } else {
        fullPath = path.join(frontendDir, mappedPath);
    }

    // Prevent directory traversal attacks
    const resolvedPath = path.resolve(fullPath);
    const allowedBase = filePath === '/index.html' ? rootDir : frontendDir;
    const isAllowed = filePath === '/index.html'
        ? resolvedPath === path.join(rootDir, 'index.html')
        : resolvedPath.startsWith(path.resolve(allowedBase) + path.sep);
    if (!isAllowed) {
        res.writeHead(403);
        res.end('Access Denied');
        return;
    }

    fs.readFile(fullPath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('ফাইলটি পাওয়া যায়নি');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end(`সার্ভার ত্রুটি: ${err.code}`);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running at http://0.0.0.0:${PORT}`);
});
