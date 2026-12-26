const express = require('express');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const results = {};

app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rukshan Pair</title>
<style>
body{font-family:sans-serif;background:#0b141a;color:#fff;text-align:center;padding:30px 15px}
.box{max-width:400px;margin:auto;background:#1f2c34;padding:25px;border-radius:15px}
input{width:90%;padding:14px;border-radius:10px;border:none;font-size:17px;text-align:center}
button{width:95%;padding:14px;margin-top:15px;border:none;border-radius:10px;background:#00a884;color:#fff;font-size:17px;font-weight:bold}
#code{font-size:32px;letter-spacing:4px;margin:20px 0;color:#00e676;font-weight:bold}
#msg{color:#ccc;line-height:1.6}
</style>
</head>
<body>
<div class="box">
<h2>🤖 Rukshan Pair</h2>
<p>WhatsApp number එක country code එකත් එක්ක දාන්න<br>උදා: 94771234567</p>
<input id="num" placeholder="9477xxxxxxx" inputmode="numeric">
<button onclick="pair()">Pair Code එක ගන්න</button>
<div id="code"></div>
<div id="msg"></div>
</div>
<script>
let timer;
async function pair(){
  const num=document.getElementById('num').value.replace(/[^0-9]/g,'');
  if(num.length<10){alert('Number එක හරියට දාන්න');return;}
  document.getElementById('msg').innerText='ටිකක් ඉන්න...';
  document.getElementById('code').innerText='';
  const r=await fetch('/pair?number='+num);
  const d=await r.json();
  if(d.error){document.getElementById('msg').innerText=d.error;return;}
  document.getElementById('code').innerText=d.code;
  document.getElementById('msg').innerHTML='WhatsApp > Linked Devices > Link with phone number instead<br>එතන මේ code එක ගහන්න';
  clearInterval(timer);
  timer=setInterval(async()=>{
    const r2=await fetch('/result?id='+d.id);
    const d2=await r2.json();
    if(d2.done){
      clearInterval(timer);
      document.getElementById('code').innerText='✅ හරි!';
      document.getElementById('msg').innerText='Session ID එක ඔයාගෙ WhatsApp එකටම එව්වා. ඒක copy කරලා bot එකේ config එකට දාන්න.';
    }
  },3000);
}
</script>
</body>
</html>`);
});

app.get('/result', (req, res) => {
  res.json({ done: !!results[req.query.id] });
});

app.get('/pair', async (req, res) => {
  const number = (req.query.number || '').replace(/[^0-9]/g, '');
  if (number.length < 10) return res.json({ error: 'Number එක වැරදියි' });

  const id = number + '_' + Date.now();
  const folder = path.join(__dirname, 'sessions', id);
  fs.mkdirSync(folder, { recursive: true });

  try {
    const { state, saveCreds } = await useMultiFileAuthState(folder);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false
    });

    sock.ev.on('creds.update', saveCreds);

    let sent = false;
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect } = update;
      if (connection === 'open' && !sent) {
        sent = true;
        setTimeout(async () => {
          try {
            const creds = fs.readFileSync(path.join(folder, 'creds.json'));
            const session = 'KnightBot!' + zlib.gzipSync(creds).toString('base64');
            await sock.sendMessage(sock.user.id, { text: session });
            results[id] = true;
          } catch (e) {
            console.log(e);
          }
          setTimeout(() => {
            try { sock.end(); } catch {}
            fs.rmSync(folder, { recursive: true, force: true });
          }, 3000);
        }, 3000);
      }
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code !== DisconnectReason.loggedOut && !sent) {
          console.log('Connection closed:', code);
        }
      }
    });

    await new Promise(r => setTimeout(r, 2000));
    if (!sock.authState.creds.registered) {
      const code = await sock.requestPairingCode(number);
      const pretty = code.match(/.{1,4}/g).join('-');
      return res.json({ code: pretty, id });
    }
    res.json({ error: 'දැනටමත් pair වෙලා' });
  } catch (e) {
    console.log(e);
    res.json({ error: 'Error එකක් ආවා, ආයෙ try කරන්න' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Pair site running on ' + PORT));
