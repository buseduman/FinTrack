const fetch = require('node-fetch'); // wait node 18+ has built in fetch, check node version first

async function testFetch() {
    try {
        const queryUrl = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=THYAO.IS,GARAN.IS`;
        const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(queryUrl)}`;
        const req = await fetch(proxyUrl);
        const res = await req.json();
        const rawData = JSON.parse(res.contents);
        console.log(JSON.stringify(rawData, null, 2));
    } catch(e) {
        console.error(e);
    }
}
testFetch();
