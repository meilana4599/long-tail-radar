# Demo video script — Long-Tail Radar (87 seconds)

Narrated walkthrough of the real app (all footage is real screenshots of the working app with live CoinGecko data). English narration, 1280×720, under 3 minutes.

| # | Shot (0:00–1:27) | Visual | Narration |
|---|---|---|---|
| 1 | 0:00–0:16 | Trending list, hero + first cards | "Meet Long-Tail Radar. It scans Solana's trending and brand-new pools using live CoinGecko onchain data, so you can spot the next token before the crowd does. No wallet, no sign-up — just open it and look." |
| 2 | 0:16–0:33 | Close-up of trending cards, verdict pills | "Every token gets a plain-language safety read. Heating up means buyers are winning and liquidity is deep enough to exit. Fresh and thin means the pool is minutes old or the liquidity is tiny — real, but easy to get stuck in." |
| 3 | 0:33–0:52 | Token detail: safety-read box + stats | "Tap any token for the full check. Here is Two Strangers: buys beat sells forty thousand to thirty-three thousand in the last day, and liquidity is almost a hundred thousand dollars. The verdict: heating up — with the exact reasons shown, not just a green label." |
| 4 | 0:52–1:09 | Detail: 30-day chart + top pools + trades | "You also get a thirty-day price chart from CoinGecko onchain data, the token's top pools with liquidity and volume, and the most recent trades — buys in green, sells in red — so you can see what traders are actually doing." |
| 5 | 1:09–1:17 | Mobile view | "It works on your phone too. Same live data, same safety read, wherever you are." |
| 6 | 1:17–1:27 | New pools list | "And the new pools tab shows what launched minutes ago. Long-Tail Radar — find it first, and check it before you swap. Data by CoinGecko." |

## Production notes

- Screenshots: real app, headless Chrome, live CoinGecko onchain data (see `screenshots/`).
- Narration: TTS segments in `docs/tts/` (trimmed, measured durations drive the shot lengths).
- Build: `ffmpeg` zoompan stills + crossfades; audio mixed to WAV first and verified with `volumedetect` before muxing.
- Output: `docs/demo-video.mp4` (1280×720, ~87s).
