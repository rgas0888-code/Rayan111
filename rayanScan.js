// سكربت بحث عمك ريان
const axios = require('axios');
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const https = require('https');


const API_BASE = 'https://anslayer.com/anime/public/anime-comments/';
const HEADERS = {
    'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 11; Build/RP1A.200720.011)',
    'Client-Id': 'android-app2',
    'Client-Secret': '7befba6263cc14c90d2f1d6da2c5cf9b251bfbbd',
    'X-Requested-With': 'com.anslayer.app',
    'Accept': 'application/json'
};


const PROBE_LIMIT = 5;
const PAGE_LIMIT = 100; // هنا حط عدد الردود بالصفخة
const MAX_RETRIES = 15;
const DELAY = 100;

// وهنا الاسماء يلي تريده يبحث عنها
const TARGET_WORDS = ['فارس', 'جلال', 'عليم'];
// هنا الكلمات يلي ماودك يحفظها اهبد اي كلام تحسه يشبه اسمك و الناس تكتبه كثير حتى ماينحفظ
const IGNORE_WORDS = ['العليم', 'فارسيين', 'جلالة', 'جلاله', 'تعليم', 'تعليمية'];

// مدري هنا الAi جلس يهبد اشياء بالكود من عنده بعد ماقلت له صلح الاخطا وخليه اذكى
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(res => rl.question(q, res));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const updateTerminal = (msg) => process.stdout.write(`\r\x1b[K${msg}`);

const http = axios.create({
    httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 50 }),
    timeout: 20000
});

async function getReplies(commentId, offset, limit, errorLog) {
    let attempts = 0;

    while (true) {
        const params = { anime_comment_id: String(commentId), _offset: offset, _limit: limit };
        const url = `${API_BASE}get-anime-comment-replies?json=${encodeURIComponent(JSON.stringify(params))}`;

        try {
            const res = await http.get(url, { headers: HEADERS });
            const data = res.data?.response?.data ?? res.data?.data ?? res.data;

            if (!Array.isArray(data)) return { error: false, empty: true, data: [] };
            return { error: false, empty: data.length === 0, data };

        } catch (err) {
            attempts++;
            if (attempts > MAX_RETRIES) {
                fs.appendFileSync(errorLog, `${commentId}\n`);
                return { error: true, empty: false, data: [] };
            }


            const wait = 3000 * Math.pow(2, attempts - 1);
            updateTerminal(`[!] خطأ في التعليق ${commentId} (المحاولة ${attempts}). إعادة المحاولة بعد ${wait/1000}ث...`);
            await sleep(wait);
        }
    }
}

async function checkAnimeMatch(commentId, targetAnimeId, errorLog) {
    const probe = await getReplies(commentId, 0, PROBE_LIMIT, errorLog);
    if (probe.error) return { error: true, skip: false, replies: [] };
    if (probe.empty) return { error: false, skip: true, replies: [] };

    const animeId = String(probe.data[0].anime_id || '');
    if (animeId !== targetAnimeId) return { error: false, skip: true, replies: [] };

    return { error: false, skip: false, replies: probe.data };
}

async function fetchAllReplies(commentId, errorLog) {
    let all = [];
    let offset = 0;

    while (true) {
        const page = await getReplies(commentId, offset, PAGE_LIMIT, errorLog);
        if (page.error) return { replies: all, error: true };
        if (page.empty) break;

        all.push(...page.data);
        if (page.data.length < PAGE_LIMIT) break;

        offset += PAGE_LIMIT;
        await sleep(150);
    }
    return { replies: all, error: false };
}


function isValidMatch(text) {
    if (!text) return false;
    let hasTarget = TARGET_WORDS.some(w => text.includes(w));
    if (!hasTarget) return false;

    let hasIgnored = IGNORE_WORDS.some(w => text.includes(w));
    return !hasIgnored;
}


function formatLog(commentId, replies) {
    let out = `\n--- ID: ${commentId} | Replies: ${replies.length} ---\n`;
    replies.forEach((r, i) => {
        const name = r.user_full_name || 'Unknown';
        const text = r.reply_text || r.comment_text || '';
        const matchFlag = isValidMatch(text) ? ' [*]' : '';
        out += `[${i+1}] ${name}: ${text} ${matchFlag}\n`;
    });
    return out;
}

async function main() {
    console.clear();
    console.log('[*] بدء تشغيل سكربت الفحص...\n');

    try { fs.mkdirSync('/sdcard/Download', { recursive: true }); } catch (e) {}

    const startId = parseInt(await ask('[-] أدخل الكمنت اي دي يلي يبدا يبحث منه: '));
    if (isNaN(startId) || startId < 1) {
        console.log('[x] خطأ: الايدي غير صالح.');
        process.exit(1);
    }

    let targetAnimeId = (await ask('[-] الأنمي اي دي افتراضي (2025): ')).trim();
    if (!targetAnimeId) targetAnimeId = '2025';

    const timestamp = Date.now();
    const outputFile = path.join('/sdcard/Download', `scan_${targetAnimeId}_${timestamp}.txt`);
    const errorFile = path.join('/sdcard/Download', `errors_${timestamp}.txt`);


    fs.writeFileSync(outputFile, `Target Anime: ${targetAnimeId} | Words: ${TARGET_WORDS.join(',')}\n=========================\n`);

    let stats = { matches: 0, checked: 0, skipped: 0, wrongAnime: 0 };
    let currentId = startId;

    console.log(`\n[*] يتم الحفظ في: ${outputFile}`);
    console.log('[*] صبر بيفحص الفحص...\n');

    while (currentId >= 1) {
        updateTerminal(`[~] فحص ID: ${currentId} | تطابق: ${stats.matches} | تخطي: ${stats.skipped} | أنمي آخر: ${stats.wrongAnime}`);

        const probe = await checkAnimeMatch(currentId, targetAnimeId, errorFile);

        if (probe.error) {
            updateTerminal(`\n[!] فشل مؤقت في ${currentId}، إيقاف لمدة دقيقة...`);
            await sleep(60000);
            continue;
        }

        if (probe.skip) {
            probe.replies.length === 0 ? stats.skipped++ : stats.wrongAnime++;
            currentId--;
            await sleep(DELAY);
            continue;
        }

        const full = await fetchAllReplies(currentId, errorFile);
        if (full.error) {
            updateTerminal(`\n[!] فشل في سحب ردود ${currentId}، إيقاف لمدة دقيقة...`);
            await sleep(60000);
            continue;
        }

        const hasMatch = full.replies.some(r => isValidMatch(r.reply_text || r.comment_text || ''));

        if (hasMatch) {
            updateTerminal('');
            console.log(`\n[+] تم فيه تطابق بالتعليق 🟢: ${currentId}`);
            fs.appendFileSync(outputFile, formatLog(currentId, full.replies));
            stats.matches++;
        }

        stats.checked++;
        currentId--;
        await sleep(DELAY);
    }

    updateTerminal('');
    console.log('\n[*] انتهى الفحص.');
    console.log(`[-] إحصائيات: يلي انفحصوا ${stats.checked} | متطابق ${stats.matches} | عدد التعليقات الفارغة اسحب عليه ${stats.skipped} | أنمي مختلف وهذا بعد اسحب عليه ${stats.wrongAnime}`);
    rl.close();
}

main().catch(err => {
    console.error('\n[x] في خطأ مدري:', err.message);
    process.exit(1);
});
