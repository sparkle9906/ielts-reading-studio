import asyncio
import json
import re
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print("Missing dependency: edge-tts. Install in a venv: pip install edge-tts", file=sys.stderr)
    sys.exit(1)

WEB_DIR = Path(__file__).resolve().parent.parent
PASSAGES_PATH = WEB_DIR / "src" / "data" / "passages.json"
AUDIO_DIR = WEB_DIR / "public" / "audio"
MANIFEST_PATH = WEB_DIR / "src" / "data" / "audio-manifest.json"

VOICES = {
    "uk": "en-GB-RyanNeural",
    "us": "en-US-GuyNeural",
}

CONCURRENCY = 8
MAX_RETRIES = 4


def word_slug(word: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", word.strip().lower()).strip("-")


def load_words() -> list[tuple[str, str]]:
    data = json.loads(PASSAGES_PATH.read_text(encoding="utf-8"))
    by_slug: dict[str, str] = {}
    for passage in data:
        for vocab in passage.get("vocab", []):
            raw = str(vocab.get("word", "")).strip().lower()
            if not raw:
                continue
            slug = word_slug(raw)
            if not slug:
                continue
            if slug in by_slug and by_slug[slug] != raw:
                raise ValueError(f"Slug collision: {slug} for '{by_slug[slug]}' vs '{raw}'")
            by_slug[slug] = raw
    return sorted(by_slug.items(), key=lambda item: item[0])


async def synth_one(
    sem: asyncio.Semaphore,
    accent: str,
    voice: str,
    slug: str,
    word: str,
    out_dir: Path,
) -> bool:
    target = out_dir / f"{slug}.mp3"
    if target.exists() and target.stat().st_size > 200:
        return True

    tmp = out_dir / f".{slug}.tmp.mp3"
    async with sem:
        for attempt in range(1, MAX_RETRIES + 1):
            try:
                communicate = edge_tts.Communicate(word, voice)
                await communicate.save(str(tmp))
                if tmp.exists() and tmp.stat().st_size > 200:
                    tmp.replace(target)
                    return True
            except Exception as exc:
                if tmp.exists():
                    tmp.unlink(missing_ok=True)
                if attempt == MAX_RETRIES:
                    print(f"[{accent}] FAILED {word} ({slug}): {exc}", file=sys.stderr)
                    return False
                await asyncio.sleep(0.8 * attempt)
    return False


async def generate_accent(accent: str, voice: str, items: list[tuple[str, str]]) -> list[str]:
    out_dir = AUDIO_DIR / accent
    out_dir.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(CONCURRENCY)

    done = 0
    total = len(items)
    generated_slugs: list[str] = []

    async def run_item(slug: str, word: str) -> None:
        nonlocal done
        ok = await synth_one(sem, accent, voice, slug, word, out_dir)
        done += 1
        if ok:
            generated_slugs.append(slug)
        if done % 50 == 0 or done == total:
            print(f"[{accent}] {done}/{total} processed ({len(generated_slugs)} ready)")

    await asyncio.gather(*(run_item(slug, word) for slug, word in items))
    return sorted(generated_slugs)


async def main() -> int:
    items = load_words()
    print(f"Loaded {len(items)} unique vocab entries from {PASSAGES_PATH}")

    uk_slugs = await generate_accent("uk", VOICES["uk"], items)
    us_slugs = await generate_accent("us", VOICES["us"], items)

    manifest = {"uk": uk_slugs, "us": us_slugs}
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote manifest to {MANIFEST_PATH} (uk={len(uk_slugs)}, us={len(us_slugs)})")

    if len(uk_slugs) != len(items) or len(us_slugs) != len(items):
        print("Warning: some audio files failed to generate.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
