if (process.env.RUN_LIVE_TESTS !== '1') {
  console.error('Set RUN_LIVE_TESTS=1 to enable public network requests.');
  process.exit(1);
}
const { serve, venues, day, DAY } = await import('../dist/index.js');
const server = await serve(0);
try {
  await Promise.all(
    venues.map(async (exchange) => {
      try {
        for (const period of ['daily', 'weekly']) {
          const url = `http://127.0.0.1:${server.address().port}/api/levels?exchange=${exchange}&period=${period}`;
          const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
          const d = await response.json();
          if (!response.ok || !(d.price > 0 && d.levels.P > 0 && d.source.time <= day(d.asOf) - DAY))
            throw new Error(d.error ?? 'Invalid levels');
          if (period === 'daily')
            console.log(
              exchange,
              'BTC',
              JSON.stringify({ price: d.price, source: d.source, levels: d.levels }),
            );
        }
        console.log(`${exchange} PASS`);
      } catch (e) {
        console.error(`${exchange} FAIL ${e.message}`);
        process.exitCode = 1;
      }
    }),
  );
} finally {
  server.close();
}
