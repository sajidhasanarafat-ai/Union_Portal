(function (global) {
    'use strict';

    const ASSET_V = '20261229a';
    const BN_MAP = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };

    const CERT_TYPES = ['citizenship', 'birth_death', 'warish_character'];

    const DEFAULT_AWARENESS_BULLETS = [
        'শিশু জন্মের ৪৫ দিনের মধ্যে জন্মনিবন্ধন করুন।',
        'ইউনিয়ন ডিজিটাল সেন্টারের সেবা গ্রহণ করুন।',
        'নিয়মিত ইউঃ পিঃ ট্যাক্স পরিশোধ করুন।',
        'ইউঃ পিঃ ট্রেড লাইসেন্স নিন।',
        'আপনার সন্তানকে স্কুলে পাঠান।',
        'বাল্য বিবাহ প্রতিরোধ করুন।',
        'মাদককে না বলুন।'
    ];

    const DEFAULT_TEMPLATE = {
        bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
        govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
        locationText: 'সদর, ময়মনসিংহ',
        certHeading: 'পরিচয়পত্র/নাগরিকত্ব সনদ',
        introText: 'এই মর্মে প্রত্যয়ন পত্র প্রদান করছি যে,',
        bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। তিনি আমার পরিচিত। তিনি অত্র ইউনিয়নের স্থায়ী বাসিন্দা ও নাগরিক। আমি যতদূর জানি তার স্বভাব-চরিত্র ভাল। আমার জানামতে তিনি সমাজ ও রাষ্ট্র বিরোধী কোন কার্যকলাপে লিপ্ত নন।',
        wishText: 'আমি তার জীবনের সর্বাঙ্গীন মঙ্গল কামনা করি।',
        awarenessBullets: DEFAULT_AWARENESS_BULLETS
    };

    const DEFAULT_TEMPLATES = {
        citizenship: { ...DEFAULT_TEMPLATE },
        birth_death: {
            bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
            govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
            unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
            locationText: 'সদর, ময়মনসিংহ',
            certHeading: 'মৃত্যু নিবন্ধন সনদ',
            introText: 'এই মর্মে নিবন্ধন প্রত্যয়ন প্রদান করছি যে,',
            bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। অত্র ইউনিয়ন পরিষদের নিবন্ধন বহির তথ্য অনুযায়ী উল্লিখিত ব্যক্তির মৃত্যু নিবন্ধন তথ্য সঠিক ও যাচাইকৃত।',
            wishText: 'আমি সংশ্লিষ্ট পরিবারের সর্বাঙ্গীন মঙ্গল ও কল্যাণ কামনা করি।',
            awarenessBullets: DEFAULT_AWARENESS_BULLETS,
            govtTitleEn: "Government of the People's Republic of Bangladesh",
            officeLine1: 'Office of the Registrar, Birth and Death Registration',
            officeLine2: '1 No. Ashtadhar Union Parishad',
            officeLine3: 'Sadar, Mymensingh, Bangladesh',
            certHeadingBn: 'মৃত্যু নিবন্ধন সনদ',
            certHeadingEn: 'Death Registration Certificate',
            rulesText: '(Rules 11, 12)',
            assistantLabel: 'Assistant to Registrar\n(Preparation , Verification)',
            registrarLabel: 'Registrar',
            footerNote: 'This Certificate is Generated from 1 No. Ashtadhar Union Parishad Portal and to Verify this Certificate Please Scan the above QR Code'
        },
        warish_character: {
            bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
            govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
            unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
            locationText: 'সদর, ময়মনসিংহ',
            certHeading: 'ওয়ারিশিয়ান ও চারিত্রিক সনদ',
            introText: 'এই মর্মে প্রত্যয়ন পত্র প্রদান করছি যে,',
            bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। তিনি অত্র ইউনিয়নের স্থায়ী বাসিন্দা। আমার জানামতে তার স্বভাব-চরিত্র ভালো এবং তিনি সমাজ ও রাষ্ট্রবিরোধী কোনো কার্যকলাপে লিপ্ত নন (ওয়ারিশিয়ান সনদের ক্ষেত্রে উল্লিখিত ওয়ারিশগণের তালিকা সঠিক)।',
            wishText: 'আমি তার/তাদের জীবনের সর্বাঙ্গীন মঙ্গল কামনা করি।',
            awarenessBullets: DEFAULT_AWARENESS_BULLETS
        }
    };

    const CERT_META = {
        citizenship: {
            key: 'citizenship',
            label: 'নাগরিকত্ব সনদ',
            shortLabel: 'নাগরিকত্ব',
            applyTitle: 'নাগরিকত্ব সনদপত্রের আবেদন ও লাইভ প্রিভিউ',
            prefix: 'CS',
            subtypes: []
        },
        birth_death: {
            key: 'birth_death',
            label: 'মৃত্যু নিবন্ধন সনদ',
            shortLabel: 'মৃত্যু নিবন্ধন',
            applyTitle: 'মৃত্যু নিবন্ধন সনদের আবেদন ও লাইভ প্রিভিউ',
            prefix: 'BD',
            subtypes: []
        },
        warish_character: {
            key: 'warish_character',
            label: 'ওয়ারিশিয়ান ও চারিত্রিক সনদ',
            shortLabel: 'ওয়ারিশিয়ান/চারিত্রিক',
            applyTitle: 'ওয়ারিশিয়ান ও চারিত্রিক সনদের আবেদন ও লাইভ প্রিভিউ',
            prefix: 'WC',
            subtypes: [
                { value: 'character', label: 'চারিত্রিক সনদ' },
                { value: 'warish', label: 'ওয়ারিশিয়ান সনদ' }
            ]
        }
    };

    function normalizeCertType(val) {
        const t = String(val || '').trim().toLowerCase();
        if (t === 'death' || t === 'death_registration') return 'birth_death';
        return CERT_TYPES.includes(t) ? t : 'citizenship';
    }

    function normalizeCertSubtype(certType, val) {
        const ct = normalizeCertType(certType);
        const s = String(val || '').trim().toLowerCase();
        if (ct === 'birth_death') return 'death';
        if (ct === 'warish_character') return s === 'warish' ? 'warish' : 'character';
        return '';
    }

    function getCertMeta(certType) {
        return CERT_META[normalizeCertType(certType)] || CERT_META.citizenship;
    }

    function getDefaultTemplate(certType) {
        const ct = normalizeCertType(certType);
        return DEFAULT_TEMPLATES[ct] || DEFAULT_TEMPLATE;
    }

    function getSubtypeLabel(certType, subtype) {
        const ct = normalizeCertType(certType);
        const st = normalizeCertSubtype(ct, subtype);
        if (ct === 'birth_death') return 'মৃত্যু নিবন্ধন সনদ';
        if (ct === 'warish_character') return st === 'warish' ? 'ওয়ারিশিয়ান সনদ' : 'চারিত্রিক সনদ';
        return '';
    }

    function toBn(v) {
        return String(v ?? '').replace(/[0-9]/g, (d) => BN_MAP[d] || d);
    }

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeSig(url) {
        const s = String(url || '').trim();
        return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s) ? s : '';
    }

    function formatBnDate(iso) {
        const dt = iso ? new Date(iso) : new Date();
        if (Number.isNaN(dt.getTime())) return '—';
        const d = String(dt.getDate()).padStart(2, '0');
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        return `${toBn(d)}/${toBn(m)}/${toBn(dt.getFullYear())}`;
    }

    function normalizeBullets(raw) {
        if (Array.isArray(raw)) {
            const cleaned = raw.map((x) => String(x || '').trim()).filter(Boolean);
            return cleaned.length > 0 ? cleaned : DEFAULT_TEMPLATE.awarenessBullets;
        }
        if (typeof raw === 'string') {
            const cleaned = raw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
            return cleaned.length > 0 ? cleaned : DEFAULT_TEMPLATE.awarenessBullets;
        }
        return DEFAULT_TEMPLATE.awarenessBullets;
    }

    function mergeTemplate(tpl, certType) {
        const base = getDefaultTemplate(certType);
        const t = tpl && typeof tpl === 'object' ? tpl : {};
        const out = {
            bismillahText: String(t.bismillahText || '').trim() || base.bismillahText,
            govtTitle: String(t.govtTitle || '').trim() || base.govtTitle,
            unionTitle: String(t.unionTitle || '').trim() || base.unionTitle,
            locationText: String(t.locationText || '').trim() || base.locationText,
            certHeading: String(t.certHeading || '').trim() || base.certHeading,
            introText: String(t.introText || '').trim() || base.introText,
            bodySuffix: String(t.bodySuffix || '').trim() || base.bodySuffix,
            wishText: String(t.wishText || '').trim() || base.wishText,
            awarenessBullets: normalizeBullets(t.awarenessBullets)
        };
        const bdDefault = DEFAULT_TEMPLATES.birth_death;
        if (certType === 'birth_death' || t.govtTitleEn !== undefined) {
            out.govtTitleEn = String(t.govtTitleEn || '').trim() || bdDefault.govtTitleEn;
            out.officeLine1 = String(t.officeLine1 || '').trim() || bdDefault.officeLine1;
            out.officeLine2 = String(t.officeLine2 || '').trim() || bdDefault.officeLine2;
            out.officeLine3 = String(t.officeLine3 || '').trim() || bdDefault.officeLine3;
            out.certHeadingBn = String(t.certHeadingBn || '').trim() || bdDefault.certHeadingBn;
            out.certHeadingEn = String(t.certHeadingEn || '').trim() || bdDefault.certHeadingEn;
            out.rulesText = String(t.rulesText || '').trim() || bdDefault.rulesText;
            out.assistantLabel = String(t.assistantLabel || '').trim() || bdDefault.assistantLabel;
            out.registrarLabel = String(t.registrarLabel || '').trim() || bdDefault.registrarLabel;
            out.footerNote = String(t.footerNote || '').trim() || bdDefault.footerNote;
        }
        return out;
    }

    function toEnDigits(v) {
        const rev = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
        return String(v ?? '').replace(/[০-৯]/g, (d) => rev[d] || d);
    }

    function formatEnDate(val) {
        if (!val) return '';
        const clean = toEnDigits(String(val).trim());
        const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(clean);
        if (isoMatch) {
            return `${String(isoMatch[3]).padStart(2, '0')}/${String(isoMatch[2]).padStart(2, '0')}/${isoMatch[1]}`;
        }
        const dmyMatch = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(clean);
        if (dmyMatch) {
            return `${String(dmyMatch[1]).padStart(2, '0')}/${String(dmyMatch[2]).padStart(2, '0')}/${dmyMatch[3]}`;
        }
        const dt = new Date(clean);
        if (Number.isNaN(dt.getTime())) return clean;
        return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    }

    function numToWordsEn(n) {
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
        if (n === 0) return 'Zero';
        if (n < 20) return ones[n];
        if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
        if (n < 1000) return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + numToWordsEn(n % 100) : '');
        if (n < 1000000) return numToWordsEn(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + numToWordsEn(n % 1000) : '');
        return String(n);
    }

    function dateToWordsEn(val) {
        const ordinals = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth',
            'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth',
            'Twentieth', 'Twenty First', 'Twenty Second', 'Twenty Third', 'Twenty Fourth', 'Twenty Fifth', 'Twenty Sixth',
            'Twenty Seventh', 'Twenty Eighth', 'Twenty Ninth', 'Thirtieth', 'Thirty First'];
        const months = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const dmy = formatEnDate(val);
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dmy);
        if (!m) return '';
        const day = Number(m[1]);
        const mon = Number(m[2]);
        const yr = Number(m[3]);
        if (!day || !mon || !yr || day > 31 || mon > 12) return '';
        return `${ordinals[day]} of ${months[mon]} ${numToWordsEn(yr)}`;
    }

    function fnvHash(str, seed) {
        let h = (2166136261 ^ (seed || 0)) >>> 0;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h;
    }

    function buildQrSvg(seedText) {
        const size = 25;
        const text = String(seedText || 'UNION-DEATH-CERT');
        const grid = Array.from({ length: size }, () => Array(size).fill(false));
        const used = Array.from({ length: size }, () => Array(size).fill(false));
        const placeFinder = (r0, c0) => {
            for (let r = -1; r <= 7; r++) {
                for (let c = -1; c <= 7; c++) {
                    const rr = r0 + r;
                    const cc = c0 + c;
                    if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
                    used[rr][cc] = true;
                    const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
                    const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
                    grid[rr][cc] = inOuter || inInner;
                }
            }
        };
        placeFinder(0, 0);
        placeFinder(0, size - 7);
        placeFinder(size - 7, 0);
        // Alignment pattern
        const ar = size - 9;
        const ac = size - 9;
        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 5; c++) {
                used[ar + r][ac + c] = true;
                grid[ar + r][ac + c] = (r === 0 || r === 4 || c === 0 || c === 4 || (r === 2 && c === 2));
            }
        }
        // Timing patterns
        for (let i = 8; i < size - 8; i++) {
            used[6][i] = true;
            grid[6][i] = i % 2 === 0;
            used[i][6] = true;
            grid[i][6] = i % 2 === 0;
        }
        let bitIdx = 0;
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (used[r][c]) continue;
                const h = fnvHash(`${text}:${r}:${c}:${Math.floor(bitIdx / 32)}`, r * 31 + c * 17);
                grid[r][c] = ((h >>> (bitIdx % 24)) & 1) === 1;
                bitIdx++;
            }
        }
        let rects = '';
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (grid[r][c]) rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1"/>`;
            }
        }
        return `<svg viewBox="0 0 ${size + 4} ${size + 4}" class="dr-qr-svg" aria-label="QR Code" shape-rendering="crispEdges"><rect width="${size + 4}" height="${size + 4}" fill="#ffffff"/><g fill="#111111">${rects}</g></svg>`;
    }

    const CODE39 = {
        '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
        '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
        'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn',
        'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
        'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn',
        'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn',
        'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn',
        'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn'
    };

    function buildBarcodeSvg(rawVal) {
        const cleaned = toEnDigits(String(rawVal || 'BD202600001')).toUpperCase().replace(/[^0-9A-Z\-.\s]/g, '').slice(0, 22) || 'BD202600001';
        const data = `*${cleaned}*`;
        let x = 2;
        let bars = '';
        for (let i = 0; i < data.length; i++) {
            const pat = CODE39[data[i]] || CODE39['0'];
            for (let j = 0; j < 9; j++) {
                const w = pat[j] === 'w' ? 2.4 : 1;
                if (j % 2 === 0) bars += `<rect x="${x.toFixed(2)}" y="0" width="${w}" height="34"/>`;
                x += w;
            }
            x += 1.2;
        }
        const totalW = x + 2;
        return `<svg viewBox="0 0 ${totalW.toFixed(1)} 34" preserveAspectRatio="none" class="dr-barcode-svg" aria-label="Barcode"><rect width="${totalW.toFixed(1)}" height="34" fill="#ffffff"/><g fill="#111111">${bars}</g></svg>`;
    }

    function ensureStyles() {
        if (!document.getElementById('rc-noto-serif-font') && !document.querySelector('link[href*="Noto+Serif+Bengali"]')) {
            const link = document.createElement('link');
            link.id = 'rc-noto-serif-font';
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;500;600;700;800&display=swap';
            document.head.appendChild(link);
        }
        if (document.getElementById('royal-cert-styles')) return;
        const style = document.createElement('style');
        style.id = 'royal-cert-styles';
        style.textContent = `
            .rc-container-ctx {
                container-type: inline-size;
                width: 100%;
                max-width: 794px;
                margin: 0 auto;
            }
            .rc-sheet {
                position: relative;
                width: 100%;
                aspect-ratio: 864 / 1152;
                background-color: #faf6ea;
                background-image: url('/cert-frame-bg.jpg?v=${ASSET_V}');
                background-size: 100% 100%;
                background-position: center;
                background-repeat: no-repeat;
                color: #1f1b24;
                font-family: var(--font-bangla, 'Noto Serif Bengali', Georgia, serif);
                box-shadow: 0 18px 46px rgba(32, 12, 54, 0.22);
                overflow: hidden;
                box-sizing: border-box;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }
            .rc-sheet.rc-compact {
                box-shadow: 0 8px 24px rgba(32, 12, 54, 0.14);
            }
            /* Center faded Bangladesh Government Seal Watermark (NOT website logo) */
            .rc-wm {
                position: absolute;
                top: 59%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: 53%;
                aspect-ratio: 1 / 1;
                object-fit: contain;
                opacity: 0.125;
                pointer-events: none;
                z-index: 1;
                user-select: none;
            }
            .rc-content {
                position: relative;
                z-index: 2;
                width: 100%;
                height: 100%;
                padding: 8.6% 12% 11.4%;
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
            }
            .rc-bismillah {
                text-align: center;
                font-size: clamp(7px, 1.92cqw, 15.5px);
                font-weight: 600;
                color: #36252b;
                line-height: 1.2;
                margin-bottom: 1.3%;
            }
            /* Purple & Gold-rimmed pill flanked by real golden baroque clasps from reference image */
            .rc-pill-row {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 100%;
            }
            .rc-pill-row-govt {
                margin-bottom: 1.3%;
            }
            .rc-pill-row-banner {
                margin-bottom: 3.6%;
            }
            .rc-wing {
                display: block;
                height: auto;
                flex-shrink: 0;
                pointer-events: none;
                user-select: none;
                position: relative;
                z-index: 1;
            }
            .rc-wing-govt {
                width: 5.6%;
            }
            .rc-wing-govt.rc-wing-l { margin-right: -0.9%; }
            .rc-wing-govt.rc-wing-r { margin-left: -0.9%; }
            .rc-wing-banner {
                width: 7.1%;
            }
            .rc-wing-banner.rc-wing-l { margin-right: -1.1%; }
            .rc-wing-banner.rc-wing-r { margin-left: -1.1%; }
            .rc-govt-pill {
                position: relative;
                z-index: 2;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                background: linear-gradient(180deg, #5a1f7e 0%, #3d0f5d 100%);
                color: #fffdf5;
                font-size: clamp(7.5px, 2.35cqw, 19.5px);
                font-weight: 700;
                line-height: 1.22;
                padding: 0.72% 4.2%;
                border-radius: 999px;
                border: 2px solid #c99b42;
                box-shadow: 0 2px 6px rgba(61, 15, 93, 0.28), inset 0 0 0 1px rgba(247, 224, 158, 0.48);
                white-space: nowrap;
            }
            .rc-banner-pill {
                position: relative;
                z-index: 2;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                background: linear-gradient(180deg, #5c2080 0%, #3b0e59 100%);
                color: #fffdf5;
                font-size: clamp(9px, 3.25cqw, 27px);
                font-weight: 700;
                line-height: 1.2;
                padding: 0.85% 5.2%;
                border-radius: 999px;
                border: 2.5px solid #c99b42;
                box-shadow: 0 3px 8px rgba(58, 14, 88, 0.3), inset 0 0 0 1.2px rgba(250, 226, 158, 0.5);
                white-space: nowrap;
            }
            /* Exact Top Bangladesh Government Seal + Golden Acanthus Wings */
            .rc-emblem-row {
                display: flex;
                align-items: center;
                justify-content: center;
                margin-bottom: 1.1%;
            }
            .rc-emblem-wings {
                width: 56%;
                max-width: 100%;
                height: auto;
                display: block;
                pointer-events: none;
                user-select: none;
            }
            .rc-union {
                text-align: center;
                font-size: clamp(12px, 5.1cqw, 42px);
                font-weight: 800;
                line-height: 1.14;
                margin: 0.3% 0 0;
                color: #461569;
                letter-spacing: 0.005em;
            }
            .rc-location {
                text-align: center;
                font-size: clamp(8.5px, 2.95cqw, 24px);
                font-weight: 700;
                line-height: 1.2;
                color: #1c1820;
                margin: 0.25% 0 1.4%;
            }
            /* Meta Row (Serial + Date) */
            .rc-meta {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                font-size: clamp(6.8px, 2.12cqw, 17px);
                color: #1d1921;
                margin-bottom: 2.3%;
                gap: 6%;
                font-weight: 500;
            }
            .rc-meta-left { display: flex; align-items: baseline; gap: 0.4em; width: 32%; }
            .rc-meta-right { display: flex; align-items: baseline; gap: 0.4em; width: 38%; }
            .rc-dot {
                flex: 1;
                border-bottom: 1.5px dotted #241f29;
                padding: 0 0.35em 0.05em;
                font-weight: 700;
                color: #120d17;
                min-width: 1.2em;
                line-height: 1.28;
            }
            /* Certificate Body */
            .rc-body {
                font-size: clamp(6.8px, 2.12cqw, 17px);
                line-height: 1.68;
                color: #1d1921;
                flex: 0 0 auto;
            }
            .rc-row {
                display: flex;
                align-items: baseline;
                gap: 0.38em;
                margin-bottom: 1.25%;
                width: 100%;
            }
            .rc-lbl { white-space: nowrap; flex-shrink: 0; font-weight: 500; }
            .rc-pair {
                display: flex;
                gap: 0.55em;
                margin-bottom: 1.25%;
                width: 100%;
            }
            .rc-pair-item {
                display: flex;
                align-items: baseline;
                gap: 0.3em;
                flex: 1;
                min-width: 0;
            }
            .rc-triple {
                display: flex;
                gap: 0.45em;
                margin-bottom: 1.25%;
                width: 100%;
            }
            .rc-triple-item {
                display: flex;
                align-items: baseline;
                gap: 0.25em;
                min-width: 0;
            }
            .rc-t1 { flex: 1.65; }
            .rc-t2 { flex: 1.1; }
            .rc-t3 { flex: 0.92; }
            .rc-prose {
                margin: 0;
                text-align: justify;
                line-height: 1.72;
            }
            .rc-prose-lead {
                display: inline-flex;
                align-items: baseline;
                gap: 0.3em;
                min-width: 40%;
                margin-right: 0.25em;
                vertical-align: baseline;
            }
            .rc-wish {
                margin: 2% 0 0;
                font-weight: 600;
            }
            /* Extra dynamic lines for birth/death & warish/character */
            .rc-extra-box {
                margin-top: 1.1%;
                padding: 0.9% 1.4%;
                border: 1px solid rgba(90, 31, 126, 0.24);
                border-radius: 6px;
                background: rgba(255, 253, 245, 0.6);
                font-size: clamp(6px, 1.82cqw, 14.5px);
                line-height: 1.45;
            }
            .rc-extra-title {
                font-weight: 700;
                color: #461569;
                margin-bottom: 0.35em;
            }
            .rc-heirs-grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 0.16em 0.9em;
                margin: 0;
                padding-left: 1.1em;
                font-size: clamp(5.6px, 1.65cqw, 13px);
                line-height: 1.38;
            }
            .rc-sheet.rc-dense .rc-pill-row-banner { margin-bottom: 2.2%; }
            .rc-sheet.rc-dense .rc-meta { margin-bottom: 1.4%; }
            .rc-sheet.rc-dense .rc-body { font-size: clamp(6.2px, 1.9cqw, 15.2px); line-height: 1.48; }
            .rc-sheet.rc-dense .rc-row,
            .rc-sheet.rc-dense .rc-pair,
            .rc-sheet.rc-dense .rc-triple { margin-bottom: 0.85%; }
            .rc-sheet.rc-dense .rc-prose { line-height: 1.5; }
            .rc-sheet.rc-dense .rc-wish { margin-top: 1.3%; }
            .rc-sheet.rc-dense .rc-footer { margin-top: 2.2%; }
            .rc-sheet.rc-dense .rc-bullets { font-size: clamp(5.2px, 1.45cqw, 11.8px); line-height: 1.36; }
            .rc-sheet.rc-dense .rc-unapproved-box { margin-top: 0.9em; }
            /* Footer: Gold Bullets (left) + Chairman Sign Block (right) */
            .rc-footer {
                display: flex;
                justify-content: space-between;
                align-items: flex-start;
                gap: 3%;
                margin-top: 3.4%;
                padding: 0 1.4% 0 1.8%;
            }
            .rc-bullets {
                list-style: none;
                margin: 0;
                padding: 0;
                font-size: clamp(5.8px, 1.64cqw, 13.2px);
                line-height: 1.46;
                color: #241d29;
                max-width: 55%;
            }
            .rc-bullets li {
                position: relative;
                padding-left: 0.95em;
                font-weight: 500;
            }
            .rc-bullets li::before {
                content: '';
                position: absolute;
                left: 0;
                top: 0.52em;
                width: 0.42em;
                height: 0.42em;
                border-radius: 50%;
                background: #c79a41;
            }
            .rc-sign-block {
                text-align: center;
                min-width: 41%;
                color: #1c1820;
                line-height: 1.32;
            }
            .rc-sign-img-wrap {
                height: clamp(20px, 7.6cqw, 62px);
                display: flex;
                align-items: flex-end;
                justify-content: center;
                margin-bottom: 0.15em;
            }
            .rc-sign-img-wrap img {
                max-height: 100%;
                max-width: 82%;
                object-fit: contain;
                display: block;
            }
            .rc-chair-name {
                font-size: clamp(7.2px, 2.35cqw, 19px);
                font-weight: 800;
                color: #4a156e;
                line-height: 1.18;
            }
            .rc-chair-qual {
                font-size: clamp(5.6px, 1.52cqw, 12.2px);
                font-weight: 700;
                color: #241d29;
                margin-top: 0.1em;
            }
            .rc-chair-title {
                font-size: clamp(6.6px, 2.02cqw, 16.5px);
                font-weight: 700;
                color: #1c1820;
                margin-top: 0.1em;
            }
            .rc-chair-meta {
                font-size: clamp(5.4px, 1.44cqw, 11.6px);
                font-weight: 600;
                color: #241d29;
                line-height: 1.38;
                margin-top: 0.12em;
            }
            .rc-unapproved-box {
                border: 1.5px dashed #b493c9;
                background: rgba(255, 252, 245, 0.85);
                border-radius: 6px;
                padding: 0.85em 0.6em;
                margin-top: 1.8em;
                font-size: clamp(5.8px, 1.52cqw, 12.2px);
                font-weight: 600;
                color: #6b4c80;
                line-height: 1.45;
            }
            .rc-track-note {
                text-align: center;
                font-size: clamp(5px, 1.12cqw, 9px);
                color: #6b5e73;
                margin-top: auto;
                padding-top: 0.7%;
                border-top: 1px dashed rgba(107, 94, 115, 0.28);
            }
            /* Authentic Official Death Registration Certificate Layout */
            .dr-sheet {
                position: relative;
                width: 100%;
                aspect-ratio: 794 / 1123;
                background: #ffffff;
                color: #111111;
                font-family: Georgia, 'Times New Roman', 'Noto Serif Bengali', serif;
                box-shadow: 0 18px 46px rgba(15, 23, 42, 0.16);
                border: 1px solid #e2e8f0;
                overflow: hidden;
                box-sizing: border-box;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }
            .dr-sheet.dr-compact {
                box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
            }
            .dr-wm {
                position: absolute;
                top: 47%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: 62%;
                aspect-ratio: 1 / 1;
                object-fit: contain;
                opacity: 0.085;
                pointer-events: none;
                z-index: 1;
                user-select: none;
                filter: grayscale(10%);
            }
            .dr-content {
                position: relative;
                z-index: 2;
                width: 100%;
                height: 100%;
                padding: 5.2% 6.4% 4.5%;
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
            }
            .dr-top-strip {
                display: grid;
                grid-template-columns: 1fr auto 1fr;
                align-items: center;
                gap: 2%;
                margin-bottom: 1.8%;
            }
            .dr-qr-wrap {
                display: flex;
                align-items: center;
                justify-content: flex-start;
                padding-left: 14%;
            }
            .dr-qr-svg {
                width: 52%;
                max-width: 100px;
                aspect-ratio: 1 / 1;
                display: block;
            }
            .dr-seal-top {
                width: clamp(38px, 11.2cqw, 90px);
                height: clamp(38px, 11.2cqw, 90px);
                object-fit: contain;
                display: block;
                margin: 0 auto;
            }
            .dr-barcode-wrap {
                display: flex;
                align-items: flex-start;
                justify-content: flex-end;
                align-self: flex-start;
                padding-top: 6%;
                padding-right: 2%;
            }
            .dr-barcode-svg {
                width: 82%;
                max-width: 195px;
                height: clamp(14px, 3.3cqw, 26px);
                display: block;
            }
            .dr-header-text {
                text-align: center;
                color: #111111;
                margin-bottom: 1.4%;
            }
            .dr-govt-en {
                font-size: clamp(9.5px, 3.2cqw, 25px);
                font-weight: 500;
                line-height: 1.24;
                letter-spacing: -0.01em;
            }
            .dr-office-line {
                font-size: clamp(7.2px, 2.25cqw, 18px);
                font-weight: 400;
                line-height: 1.3;
                color: #1a1a1a;
            }
            .dr-title-bilingual {
                margin: 1.4% 0 0.25%;
                font-size: clamp(9px, 2.95cqw, 23px);
                font-weight: 700;
                line-height: 1.28;
                color: #0b0b0b;
                font-family: 'Noto Serif Bengali', Georgia, 'Times New Roman', serif;
            }
            .dr-rules {
                font-size: clamp(6.6px, 2.0cqw, 16px);
                font-weight: 500;
                color: #1a1a1a;
                margin-top: 0.2%;
            }
            .dr-meta-row {
                display: grid;
                grid-template-columns: 1fr 1.25fr 1fr;
                align-items: start;
                gap: 2%;
                margin: 1.2% 0 2.6%;
                font-size: clamp(6.2px, 1.92cqw, 15px);
                line-height: 1.38;
                color: #111111;
            }
            .dr-meta-left { text-align: left; white-space: nowrap; }
            .dr-meta-center { text-align: center; }
            .dr-meta-right { text-align: right; white-space: nowrap; }
            .dr-reg-num {
                font-size: clamp(7.4px, 2.4cqw, 19px);
                font-weight: 600;
                letter-spacing: 0.03em;
                margin-top: 0.35em;
                font-family: Georgia, 'Times New Roman', serif;
                color: #0a0a0a;
            }
            .dr-vital-lines {
                font-size: clamp(6.6px, 2.05cqw, 16.5px);
                line-height: 1.56;
                color: #111111;
                margin-bottom: 1.8%;
            }
            .dr-vital-pair {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 4%;
                padding-right: 4%;
            }
            .dr-vital-nid {
                margin-top: 0.22%;
                font-weight: 500;
                font-family: 'Noto Serif Bengali', Georgia, 'Times New Roman', serif;
            }
            .dr-bilingual-table {
                width: 100%;
                border-collapse: collapse;
                table-layout: fixed;
                font-size: clamp(6.2px, 1.92cqw, 15.2px);
                line-height: 1.44;
                color: #111111;
                margin-top: 0.4%;
            }
            .dr-bilingual-table td {
                vertical-align: top;
                padding: 0.45% 0.3% 0.95%;
            }
            .dr-col-bl {
                width: 21%;
                font-family: 'Noto Serif Bengali', Georgia, serif;
                font-weight: 500;
                padding-right: 0.5%;
            }
            .dr-col-bv {
                width: 29%;
                font-family: 'Noto Serif Bengali', Georgia, serif;
                font-weight: 500;
                padding-right: 2.2%;
                word-break: break-word;
            }
            .dr-col-el {
                width: 21%;
                font-family: Georgia, 'Times New Roman', serif;
                font-weight: 500;
                padding-right: 0.5%;
            }
            .dr-col-ev {
                width: 29%;
                font-family: Georgia, 'Times New Roman', serif;
                font-weight: 500;
                word-break: break-word;
            }
            .dr-colon {
                display: inline-block;
                margin-right: 0.4em;
            }
            .dr-spacer td {
                padding: 0.65% 0;
            }
            .dr-signatures {
                margin-top: auto;
                display: flex;
                justify-content: space-between;
                align-items: flex-end;
                gap: 6%;
                padding: 4% 2% 2.8%;
            }
            .dr-sig-col {
                width: 42%;
                font-size: clamp(6.6px, 2.02cqw, 16px);
                line-height: 1.38;
                color: #111111;
            }
            .dr-sig-left { text-align: left; }
            .dr-sig-right { text-align: left; padding-left: 12%; }
            .dr-sig-img-box {
                height: clamp(22px, 7.2cqw, 58px);
                display: flex;
                align-items: flex-end;
                justify-content: flex-start;
                margin-bottom: 0.25em;
            }
            .dr-sig-img-box img {
                max-height: 100%;
                max-width: 82%;
                object-fit: contain;
                display: block;
            }
            .dr-sig-name {
                font-family: 'Noto Serif Bengali', Georgia, serif;
                font-weight: 700;
                font-size: clamp(6.8px, 2.0cqw, 16px);
                color: #111111;
            }
            .dr-sig-meta {
                font-family: 'Noto Serif Bengali', Georgia, serif;
                font-size: clamp(5.6px, 1.48cqw, 11.8px);
                color: #333333;
                line-height: 1.35;
            }
            .dr-unapproved-box {
                border: 1.4px dashed #94a3b8;
                background: rgba(248, 250, 252, 0.92);
                border-radius: 5px;
                padding: 0.7em 0.65em;
                font-family: 'Noto Serif Bengali', Georgia, serif;
                font-size: clamp(5.4px, 1.4cqw, 11.2px);
                font-weight: 600;
                color: #475569;
                line-height: 1.42;
                text-align: center;
            }
            .dr-footer-note {
                text-align: center;
                font-size: clamp(5px, 1.42cqw, 11.2px);
                font-family: Arial, 'Helvetica Neue', sans-serif;
                color: #1f2937;
                line-height: 1.4;
                margin-top: 1.2%;
                padding-top: 0.4%;
            }
            .dr-footer-track {
                font-size: clamp(4.6px, 1.12cqw, 9px);
                color: #64748b;
                margin-top: 0.25em;
            }
            @media print {
                .rc-container-ctx {
                    max-width: none !important;
                    width: 210mm !important;
                    margin: 0 !important;
                }
                .rc-sheet,
                .dr-sheet {
                    width: 210mm !important;
                    height: 297mm !important;
                    aspect-ratio: auto !important;
                    box-shadow: none !important;
                    border: none !important;
                    margin: 0 !important;
                }
                .rc-govt-pill,
                .rc-banner-pill,
                .rc-sheet,
                .dr-sheet,
                .rc-bullets li::before {
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function renderDeathCertificateHtml(options) {
        ensureStyles();
        const opts = options || {};
        const app = opts.application || {};
        const extra = (app.extraFields && typeof app.extraFields === 'object') ? app.extraFields : {};
        const tpl = mergeTemplate(opts.template || app.templateSnapshot || getDefaultTemplate('birth_death'), 'birth_death');
        const showChairman = Boolean(opts.showChairman);
        const chairman = opts.chairman || {};
        const compactClass = opts.compact ? ' dr-compact' : '';

        const regNoRaw = extra.regNo || app.serialNo || (opts.showPendingNote ? 'Pending Approval' : '');
        const regDateStr = extra.regDate
            ? formatEnDate(extra.regDate)
            : (app.approvedAt ? formatEnDate(app.approvedAt) : (opts.showLiveDate ? formatEnDate(new Date().toISOString()) : ''));
        const issueDateStr = extra.issueDate
            ? formatEnDate(extra.issueDate)
            : (app.approvedAt ? formatEnDate(app.approvedAt) : (opts.showLiveDate ? formatEnDate(new Date().toISOString()) : ''));
        const dobStr = app.dob ? formatEnDate(app.dob) : '';
        const deathDateRaw = extra.eventDate || '';
        const deathDateStr = deathDateRaw ? formatEnDate(deathDateRaw) : '';
        const deathWordsStr = (extra.deathDateWords || '').trim() || (deathDateRaw ? dateToWordsEn(deathDateRaw) : '');
        const nidStr = (extra.nidNo || app.nidOrBirthReg || '').trim();
        const sexStr = (extra.sex || '').trim();

        const nameBn = app.applicantName || '';
        const nameEn = extra.nameEn || '';
        const motherBn = app.motherName || '';
        const motherEn = extra.motherNameEn || '';
        const motherNatBn = extra.motherNationality || 'বাংলাদেশী';
        const motherNatEn = extra.motherNationalityEn || 'Bangladeshi';
        const fatherBn = app.fatherOrHusband || '';
        const fatherEn = extra.fatherNameEn || '';
        const fatherNatBn = extra.fatherNationality || 'বাংলাদেশী';
        const fatherNatEn = extra.fatherNationalityEn || 'Bangladeshi';
        const placeFallbackBn = [app.village, app.postOffice].filter(Boolean).join(', ');
        const placeBn = extra.placeOfDeath || placeFallbackBn || 'সদর, ময়মনসিংহ, বাংলাদেশ';
        const placeEn = extra.placeOfDeathEn || 'Sadar, Mymensingh, Bangladesh';
        const spouseBn = extra.spouseName || '';
        const spouseEn = extra.spouseNameEn || '';
        const causeBn = extra.causeOfDeath || '';
        const causeEn = extra.causeOfDeathEn || '';

        const qrSeed = `${app.trackingCode || ''}|${regNoRaw}|${nidStr}|${nameBn}`;
        const qrSvg = buildQrSvg(qrSeed);
        const barcodeSvg = buildBarcodeSvg(regNoRaw || app.trackingCode || 'BD202600001');

        const cName = chairman.chairmanName || app.chairmanName || '';
        const cTitle = chairman.chairmanTitle || app.chairmanTitle || '';
        const cUnionLine = chairman.chairmanUnionLine !== undefined
            ? chairman.chairmanUnionLine
            : (app.chairmanUnionLine || '');
        const sig = safeSig(chairman.signatureDataUrl !== undefined ? chairman.signatureDataUrl : app.chairmanSignature);

        const assistantLines = String(tpl.assistantLabel || 'Assistant to Registrar\n(Preparation , Verification)')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => esc(l))
            .join('<br>');

        const leftSigHtml = showChairman
            ? `
                <div class="dr-sig-col dr-sig-left">
                    <div class="dr-sig-img-box"></div>
                    <div><strong>Seal &amp; Signature</strong></div>
                    <div>${assistantLines}</div>
                </div>
            `
            : `
                <div class="dr-sig-col dr-sig-left">
                    <div class="dr-unapproved-box">
                        অনুমোদনের পর<br>যাচাইকারীর সিল ও স্বাক্ষর যুক্ত হবে
                    </div>
                </div>
            `;

        const rightSigHtml = (showChairman && cName)
            ? `
                <div class="dr-sig-col dr-sig-right">
                    <div class="dr-sig-img-box">
                        ${sig ? `<img src="${sig}" alt="স্বাক্ষর">` : (opts.showNoSigHint ? '<span style="font-size:0.72em;color:#64748b;border-bottom:1px dashed #94a3b8;padding-bottom:2px;">(স্বাক্ষর আপলোড হয়নি)</span>' : '')}
                    </div>
                    <div><strong>Seal &amp; Signature</strong></div>
                    <div>${esc(tpl.registrarLabel || 'Registrar')}</div>
                    <div class="dr-sig-name">${esc(cName)}</div>
                    ${cTitle || cUnionLine ? `<div class="dr-sig-meta">${esc(cTitle)}${cTitle && cUnionLine ? ', ' : ''}${esc(cUnionLine)}</div>` : ''}
                </div>
            `
            : `
                <div class="dr-sig-col dr-sig-right">
                    <div class="dr-unapproved-box">
                        অনুমোদনের পর<br>চেয়ারম্যান / রেজিস্ট্রারের নাম ও স্বাক্ষর যুক্ত হবে
                    </div>
                </div>
            `;

        const trackFoot = app.trackingCode
            ? `<div class="dr-footer-track">Tracking Code: <strong>${esc(app.trackingCode)}</strong> • ${esc(tpl.officeLine2 || '1 No. Ashtadhar Union Parishad')}</div>`
            : '';

        return `
            <div class="rc-container-ctx">
                <article class="dr-sheet${compactClass}">
                    <img src="/cert-bd-seal.png?v=${ASSET_V}" alt="" class="dr-wm">
                    <div class="dr-content">
                        <div class="dr-top-strip">
                            <div class="dr-qr-wrap">${qrSvg}</div>
                            <img src="/cert-bd-seal.png?v=${ASSET_V}" alt="${esc(tpl.govtTitleEn)}" class="dr-seal-top">
                            <div class="dr-barcode-wrap">${barcodeSvg}</div>
                        </div>

                        <div class="dr-header-text">
                            <div class="dr-govt-en">${esc(tpl.govtTitleEn)}</div>
                            <div class="dr-office-line">${esc(tpl.officeLine1)}</div>
                            <div class="dr-office-line">${esc(tpl.officeLine2)}</div>
                            <div class="dr-office-line">${esc(tpl.officeLine3)}</div>
                            <div class="dr-title-bilingual">${esc(tpl.certHeadingBn)} / ${esc(tpl.certHeadingEn)}</div>
                            <div class="dr-rules">${esc(tpl.rulesText)}</div>
                        </div>

                        <div class="dr-meta-row">
                            <div class="dr-meta-left">Date of Registration &nbsp;${esc(regDateStr)}</div>
                            <div class="dr-meta-center">
                                <div>Death Registration Number</div>
                                <div class="dr-reg-num">${esc(toEnDigits(regNoRaw))}</div>
                            </div>
                            <div class="dr-meta-right">Date of issuance &nbsp;${esc(issueDateStr)}</div>
                        </div>

                        <div class="dr-vital-lines">
                            <div class="dr-vital-pair">
                                <span>Date of Birth: &nbsp;${esc(dobStr)}</span>
                                <span>Sex : &nbsp;${esc(sexStr || '—')}</span>
                            </div>
                            <div>Date of Death: &nbsp;${esc(deathDateStr)}</div>
                            <div>Date of Death in word: &nbsp;${esc(deathWordsStr)}</div>
                            <div class="dr-vital-nid">এনআইডি নম্বর / NID Number: &nbsp;<strong>${esc(toEnDigits(nidStr) || '—')}</strong></div>
                        </div>

                        <table class="dr-bilingual-table">
                            <tbody>
                                <tr>
                                    <td class="dr-col-bl">নাম</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(nameBn)}</td>
                                    <td class="dr-col-el">Name</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(nameEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">মাতা</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(motherBn)}</td>
                                    <td class="dr-col-el">Mother</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(motherEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">মাতার জাতীয়তা</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(motherNatBn)}</td>
                                    <td class="dr-col-el">Nationality</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(motherNatEn)}</td>
                                </tr>
                                <tr class="dr-spacer"><td colspan="4"></td></tr>
                                <tr>
                                    <td class="dr-col-bl">পিতা</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(fatherBn)}</td>
                                    <td class="dr-col-el">Father</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(fatherEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">পিতার জাতীয়তা</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(fatherNatBn)}</td>
                                    <td class="dr-col-el">Nationality</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(fatherNatEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">মৃত্যু স্থান</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(placeBn)}</td>
                                    <td class="dr-col-el">Place Of Death</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(placeEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">স্বামী/ স্ত্রীর নাম</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(spouseBn)}</td>
                                    <td class="dr-col-el">Spouse Name</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(spouseEn)}</td>
                                </tr>
                                <tr>
                                    <td class="dr-col-bl">মৃত্যুর কারণ<br>(আইসিডি ভার্সন অনুসারে)</td>
                                    <td class="dr-col-bv"><span class="dr-colon">:</span>${esc(causeBn)}</td>
                                    <td class="dr-col-el">Cause Of Death<br>(As Per ICD)</td>
                                    <td class="dr-col-ev"><span class="dr-colon">:</span>${esc(causeEn)}</td>
                                </tr>
                            </tbody>
                        </table>

                        <div class="dr-signatures">
                            ${leftSigHtml}
                            ${rightSigHtml}
                        </div>

                        <div class="dr-footer-note">
                            <div>${esc(tpl.footerNote)}</div>
                            ${trackFoot}
                        </div>
                    </div>
                </article>
            </div>
        `;
    }

    function renderCertificateHtml(options) {
        ensureStyles();
        const opts = options || {};
        const app = opts.application || {};
        const certType = normalizeCertType(opts.certType || app.certType);
        if (certType === 'birth_death') {
            return renderDeathCertificateHtml(opts);
        }
        const certSubtype = normalizeCertSubtype(certType, opts.certSubtype || app.certSubtype);
        const extra = (app.extraFields && typeof app.extraFields === 'object') ? app.extraFields : {};
        const tpl = mergeTemplate(opts.template || app.templateSnapshot || getDefaultTemplate(certType), certType);
        const showChairman = Boolean(opts.showChairman);
        const chairman = opts.chairman || {};
        const compactClass = opts.compact ? ' rc-compact' : '';

        const heirsList = certType === 'warish_character' && certSubtype === 'warish'
            ? String(extra.heirsText || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 12)
            : [];
        const hasExtraRows = (certType === 'warish_character' && (certSubtype === 'warish' || extra.deceasedName || heirsList.length > 0));
        const denseClass = (heirsList.length > 2 || (certType === 'warish_character' && certSubtype === 'warish')) ? ' rc-dense' : '';

        let extraHtml = '';
        if (certType === 'warish_character' && certSubtype === 'warish') {
            const heirsItems = heirsList.length > 0
                ? heirsList.map((h) => `<li>${esc(h)}</li>`).join('')
                : '<li>ওয়ারিশগণের তালিকা সংযোজনের পর এখানে প্রদর্শিত হবে</li>';
            extraHtml = `
                <div class="rc-extra-box">
                    <div class="rc-row" style="margin-bottom:0.45em;">
                        <span class="rc-lbl">মৃত ব্যক্তির নাম :</span>
                        <span class="rc-dot">${esc(extra.deceasedName || '')}</span>
                    </div>
                    <div class="rc-extra-title">আইনানুগ ওয়ারিশগণের তালিকা:</div>
                    <ol class="rc-heirs-grid">${heirsItems}</ol>
                </div>
            `;
        } else if (certType === 'warish_character' && certSubtype === 'character') {
            extraHtml = `
                <div class="rc-row" style="margin-top:0.3%; margin-bottom:0.9%;">
                    <span class="rc-lbl">সনদের ধরন :</span>
                    <span class="rc-dot">চারিত্রিক সনদ</span>
                </div>
            `;
        }

        const headingText = hasExtraRows && opts.useSubtypeHeading && certSubtype
            ? getSubtypeLabel(certType, certSubtype)
            : tpl.certHeading;

        const serialText = opts.serialOverride !== undefined
            ? opts.serialOverride
            : (app.serialNo || (opts.showPendingNote ? 'অনুমোদনের পর' : ''));
        const dateText = opts.dateOverride !== undefined
            ? opts.dateOverride
            : (app.approvedAt ? formatBnDate(app.approvedAt) : (opts.showLiveDate ? formatBnDate(new Date().toISOString()) : ''));

        const cName = chairman.chairmanName || app.chairmanName || '';
        const cQual = chairman.chairmanQualification !== undefined ? chairman.chairmanQualification : (app.chairmanQualification || '');
        const cTitle = chairman.chairmanTitle || app.chairmanTitle || 'চেয়ারম্যান';
        const cUnionLine = chairman.chairmanUnionLine !== undefined
            ? chairman.chairmanUnionLine
            : (app.chairmanUnionLine || `${tpl.unionTitle}, ${tpl.locationText}`);
        const cMob = chairman.chairmanMobile !== undefined ? chairman.chairmanMobile : (app.chairmanMobile || '');
        const cEmail = chairman.chairmanEmail !== undefined ? chairman.chairmanEmail : (app.chairmanEmail || '');
        const sig = safeSig(chairman.signatureDataUrl !== undefined ? chairman.signatureDataUrl : app.chairmanSignature);

        const bulletsHtml = tpl.awarenessBullets.map((b) => `<li>${esc(b)}</li>`).join('');

        let signBlockHtml = '';
        if (showChairman && cName) {
            signBlockHtml = `
                <div class="rc-sign-block">
                    <div class="rc-sign-img-wrap">
                        ${sig ? `<img src="${sig}" alt="চেয়ারম্যানের স্বাক্ষর">` : (opts.showNoSigHint ? '<span style="font-size:0.75em;color:#7e6f88;border-bottom:1px dashed #a89ab3;padding-bottom:2px;">(স্বাক্ষর আপলোড হয়নি)</span>' : '')}
                    </div>
                    <div class="rc-chair-name">${esc(cName)}</div>
                    ${cQual ? `<div class="rc-chair-qual">${esc(cQual)}</div>` : ''}
                    <div class="rc-chair-title">${esc(cTitle)}</div>
                    <div class="rc-chair-meta">
                        ${cUnionLine ? `${esc(cUnionLine)}<br>` : ''}
                        ${cMob ? `মোবাইল : ${esc(cMob)}<br>` : ''}
                        ${cEmail ? `ই-মেইল : ${esc(cEmail)}` : ''}
                    </div>
                </div>
            `;
        } else {
            signBlockHtml = `
                <div class="rc-sign-block">
                    <div class="rc-unapproved-box">
                        অনুমোদনের পর<br>চেয়ারম্যানের নাম ও স্বাক্ষর যুক্ত হবে
                    </div>
                </div>
            `;
        }

        const trackFoot = app.trackingCode
            ? `<div class="rc-track-note">ট্র্যাকিং কোড: <strong>${esc(app.trackingCode)}</strong> • ${esc(tpl.unionTitle)}, ${esc(tpl.locationText)}</div>`
            : '';

        return `
            <div class="rc-container-ctx">
                <article class="rc-sheet${compactClass}${denseClass}">
                    <img src="/cert-bd-seal.png?v=${ASSET_V}" alt="" class="rc-wm">
                    <div class="rc-content">
                        <div class="rc-bismillah">${esc(tpl.bismillahText)}</div>
                        <div class="rc-pill-row rc-pill-row-govt">
                            <img src="/cert-wing-left.png?v=${ASSET_V}" alt="" class="rc-wing rc-wing-govt rc-wing-l">
                            <span class="rc-govt-pill">${esc(tpl.govtTitle)}</span>
                            <img src="/cert-wing-right.png?v=${ASSET_V}" alt="" class="rc-wing rc-wing-govt rc-wing-r">
                        </div>
                        <div class="rc-emblem-row">
                            <img src="/cert-emblem-wings.png?v=${ASSET_V}" alt="${esc(tpl.govtTitle)}" class="rc-emblem-wings">
                        </div>
                        <h1 class="rc-union">${esc(tpl.unionTitle)}</h1>
                        <div class="rc-location">${esc(tpl.locationText)}</div>
                        <div class="rc-pill-row rc-pill-row-banner">
                            <img src="/cert-wing-left.png?v=${ASSET_V}" alt="" class="rc-wing rc-wing-banner rc-wing-l">
                            <div class="rc-banner-pill">${esc(headingText)}</div>
                            <img src="/cert-wing-right.png?v=${ASSET_V}" alt="" class="rc-wing rc-wing-banner rc-wing-r">
                        </div>

                        <div class="rc-meta">
                            <div class="rc-meta-left">
                                <span class="rc-lbl">ক্রমিক নং-</span>
                                <span class="rc-dot">${esc(serialText)}</span>
                            </div>
                            <div class="rc-meta-right">
                                <span class="rc-lbl">তারিখ :</span>
                                <span class="rc-dot">${esc(dateText)}</span>
                            </div>
                        </div>

                        <div class="rc-body">
                            <div class="rc-row">
                                <span class="rc-lbl">${esc(tpl.introText)}</span>
                                <span class="rc-dot">${esc(app.applicantName || '')}</span>
                            </div>
                            <div class="rc-pair">
                                <div class="rc-pair-item">
                                    <span class="rc-lbl">পিতা/স্বামী :</span>
                                    <span class="rc-dot">${esc(app.fatherOrHusband || '')}</span>
                                </div>
                                <div class="rc-pair-item">
                                    <span class="rc-lbl">মাতা :</span>
                                    <span class="rc-dot">${esc(app.motherName || '')}</span>
                                </div>
                            </div>
                            <div class="rc-triple">
                                <div class="rc-triple-item rc-t1">
                                    <span class="rc-lbl">গ্রাম :</span>
                                    <span class="rc-dot">${esc(app.village || '')}</span>
                                </div>
                                <div class="rc-triple-item rc-t2">
                                    <span class="rc-lbl">হোল্ডিং নং :</span>
                                    <span class="rc-dot">${esc(app.holdingNo || '')}</span>
                                </div>
                                <div class="rc-triple-item rc-t3">
                                    <span class="rc-lbl">ওয়ার্ড নং :</span>
                                    <span class="rc-dot">${esc(app.ward ? toBn(app.ward) : '')}</span>
                                </div>
                            </div>
                            <p class="rc-prose">
                                <span class="rc-prose-lead"><span class="rc-lbl">ডাকঘর :</span><span class="rc-dot">${esc(app.postOffice || '')}</span></span>${esc(tpl.bodySuffix)}
                            </p>
                            ${extraHtml}
                            <p class="rc-wish">${esc(tpl.wishText)}</p>
                        </div>

                        <div class="rc-footer">
                            <ul class="rc-bullets">${bulletsHtml}</ul>
                            ${signBlockHtml}
                        </div>
                        ${trackFoot}
                    </div>
                </article>
            </div>
        `;
    }

    global.RoyalCertRenderer = {
        CERT_TYPES,
        CERT_META,
        DEFAULT_TEMPLATE,
        DEFAULT_TEMPLATES,
        normalizeCertType,
        normalizeCertSubtype,
        getCertMeta,
        getDefaultTemplate,
        getSubtypeLabel,
        renderCertificateHtml,
        renderDeathCertificateHtml,
        mergeTemplate,
        normalizeBullets,
        formatBnDate,
        formatEnDate,
        dateToWordsEn,
        toBn,
        esc,
        safeSig
    };
})(window);
