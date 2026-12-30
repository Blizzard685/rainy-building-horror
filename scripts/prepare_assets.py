#!/usr/bin/env python3
"""Prepare CC0 + original generated audio/image assets into src/generated/*.js (single-file inline).

Sources:
- Real recordings: Freesound HQ previews verified CC0 (metadata in lou_assets_research/asset_sources.json).
- Classical paintings: Cleveland Museum of Art Open Access (CC0).
- Backrooms textures: Poly Haven (CC0).
- Custom horror apparition & creature textures: original images generated for this project (no third-party rights).
"""
import base64
import json
import os
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RESEARCH = Path(os.environ.get("LOU_ASSETS_RESEARCH", r"D:\临时下载\lou_assets_research"))
FINAL_IMG = RESEARCH / "images" / "final"
AUDIO_RAW = RESEARCH / "audio" / "raw"
VIBE = RESEARCH / "generated_custom"
REPO_AUDIO_DIR = ROOT / "assets" / "audio" / "cc0"
OUT_DIR = ROOT / "src" / "generated"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def resolve_ffmpeg():
    candidates = [
        ROOT / "node_modules" / "ffmpeg-static" / "ffmpeg.exe",
        ROOT / "node_modules" / "ffmpeg-static" / "ffmpeg",
    ]
    for c in candidates:
        if c.exists() and c.stat().st_size > 20_000_000:
            return c
    try:
        import imageio_ffmpeg  # type: ignore
        return Path(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:
        return Path("ffmpeg")


FFMPEG = resolve_ffmpeg()

sys.stdout.reconfigure(encoding="utf-8")

# id: (raw_filename, start_s, dur_s, loudnorm_I, fade_bool)
AUDIO_SPECS = {
    "step_wood_walk": ("footsteps_wood_floor_walk_331452.mp3", 0.2, 4.0, -17, True),
    "step_wood_single": ("footstep_wood_single_toe_421153.mp3", 0.0, 0.22, -15, False),
    "step_concrete_walk": ("footsteps_concrete_walk_459964.mp3", 0.4, 4.0, -17, True),
    "step_far_neighbour": ("footsteps_neighbour_far_210592.mp3", 8.0, 7.0, -16, True),
    "whistle_happy": ("whistle_human_happy_532754.mp3", 1.0, 3.0, -17, True),
    "whistle_02": ("whistle_02_832320.mp3", 1.5, 2.5, -17, True),
    "breath_agitated": ("breathing_agitated_516696.mp3", 0.5, 3.0, -17, True),
    "breath_heavy": ("breathing_heavy_1_386573.mp3", 1.0, 3.0, -17, True),
    "laugh_evil": ("evil_laugh_169826.mp3", 1.0, 4.0, -16, True),
    "laugh_woman": ("creepy_woman_laughter_echo_779213.mp3", 1.0, 4.0, -16, True),
    "door_creak": ("door_wood_creak_2_475484.mp3", 0.0, 1.9, -16, False),
    "door_squeak": ("opening_squeaky_wooden_door_216881.mp3", 0.0, 3.5, -16, True),
    "door_slam_heavy": ("wooden_door_slamming_open_389811.mp3", 0.0, 2.4, -14, False),
    "door_slam_interior": ("interior_door_slam_136537.mp3", 0.0, 1.7, -14, False),
    "cup_saucer": ("cup_and_saucer_2_568758.mp3", 0.0, 0.7, -16, False),
    "cup_tap": ("cup_01_368614.mp3", 0.0, 0.5, -16, False),
    "chair_drag": ("chair_dragged_186437.mp3", 0.0, 2.8, -16, True),
    "chair_drag2": ("chair_against_floor_drag_406705.mp3", 0.0, 2.0, -16, False),
    "drawer_move": ("drawer_open_close_530825.mp3", 0.0, 2.2, -16, True),
    "drawer_short": ("wooden_drawer_short_573161.mp3", 0.0, 0.5, -16, False),
    "metal_hit": ("hit_metallic_01_406562.mp3", 0.0, 0.68, -14, False),
    "metal_multi": ("metal_multi_hits_585258.mp3", 0.0, 1.8, -14, False),
    "keys_jingle": ("keys_jingling_166007.mp3", 0.0, 3.2, -16, True),
    "key_jingle_short": ("key_jingle_145383.mp3", 0.0, 2.0, -16, True),
    "whisper_four": ("four_voices_whispering_193818.mp3", 4.0, 5.5, -16, True),
    "whisper_creepy": ("creepy_whispering_234044.mp3", 1.0, 3.0, -17, True),
    "wind_interior": ("wind_interior_howling_576970.mp3", 8.0, 8.0, -20, True),
    "geiger_burst": ("civil_defense_geiger_hardware_417424.mp3", 2.0, 2.4, -14, True),
}


def run_ffmpeg(args):
    cmd = [str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y"] + [str(a) for a in args]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def make_geiger_clicks(meta_map):
    raw_path = AUDIO_RAW / "civil_defense_geiger_hardware_417424.mp3"
    sr = 22050
    cmd = [str(FFMPEG), "-hide_banner", "-loglevel", "error", "-ss", "1.0", "-t", "8.0",
           "-i", str(raw_path), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    pcm = subprocess.run(cmd, check=True, stdout=subprocess.PIPE).stdout
    n = len(pcm) // 4
    vals = struct.unpack("<" + "f" * n, pcm[: n * 4])
    peak = max(abs(v) for v in vals) or 1.0
    thresh = peak * 0.5
    clicks = []
    last_idx = -int(0.09 * sr)
    for i in range(1, n - 1):
        if abs(vals[i]) >= thresh and abs(vals[i]) >= abs(vals[i - 1]) and abs(vals[i]) >= abs(vals[i + 1]):
            if i - last_idx >= int(0.085 * sr):
                clicks.append(i)
                last_idx = i
            if len(clicks) >= 40:
                break
    chosen = clicks[2:12:3][:3]
    if not chosen:
        chosen = [int(0.2 * sr), int(0.8 * sr), int(1.4 * sr)]
    out = {}
    meta_base = meta_map["civil_defense_geiger_hardware_417424.mp3"]
    for idx, ci in enumerate(chosen, 1):
        pre = int(0.003 * sr)
        post = int(0.05 * sr)
        seg = list(vals[max(0, ci - pre): min(n, ci + post)])
        m = max(abs(v) for v in seg) or 1.0
        gain = 0.85 / m
        nf = len(seg)
        for j in range(nf):
            t = j / nf
            fade = min(1.0, j / max(1, int(0.0008 * sr))) * (1.0 if t < 0.25 else max(0.0, 1.0 - (t - 0.25) / 0.75))
            seg[j] = seg[j] * gain * fade
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
            tmp_wav = tf.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32767)) for v in seg))
        ogg_path = Path(tmp_wav).with_suffix(".ogg")
        run_ffmpeg(["-i", tmp_wav, "-c:a", "libvorbis", "-q:a", "4", ogg_path])
        data = ogg_path.read_bytes()
        out[f"geiger_click{idx}"] = (data, 0.053, {
            "title": meta_base["title"] + "（单发硬件咔哒声截取）",
            "author": meta_base["author"],
            "license": "CC0",
            "freesound_id": meta_base["freesound_id"],
            "source_page_url": meta_base["source_page_url"],
            "trim": "单发脉冲截取（约 53ms）",
            "use": "探测仪单次盖革计数点击（真实盖革硬件录音截取，按距离调度间隔）",
        })
        os.unlink(tmp_wav)
        os.unlink(ogg_path)
    return out


def process_repo_audio():
    """Encode self-contained CC0 slices committed in assets/audio/cc0 (works offline on any machine)."""
    manifest_path = REPO_AUDIO_DIR / "manifest.json"
    if not manifest_path.exists():
        return {}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))["clips"]
    out = {}
    total_bytes = 0
    with tempfile.TemporaryDirectory() as td:
        for cid, spec in manifest.items():
            src = REPO_AUDIO_DIR / spec["file"]
            assert src.exists(), f"missing repo audio source {src}"
            dur = float(spec["dur"])
            lufs = spec.get("lufs", -16)
            af = f"loudnorm=I={lufs}:TP=-1.5:LRA=11"
            if spec.get("fade"):
                fi = float(spec.get("fadeIn", 0.03))
                fo = float(spec.get("fadeOut", 0.25))
                af += f",afade=t=in:st=0:d={fi},afade=t=out:st={max(0.0, dur - fo):.3f}:d={fo}"
            ogg_path = Path(td) / f"{cid}.ogg"
            run_ffmpeg([
                "-i", src, "-t", dur, "-vn", "-ac", "1", "-ar", "44100",
                "-af", af, "-c:a", "libvorbis", "-q:a", "2", ogg_path,
            ])
            data = ogg_path.read_bytes()
            total_bytes += len(data)
            out[cid] = {
                "dataUri": "data:audio/ogg;base64," + base64.b64encode(data).decode("ascii"),
                "bytes": len(data),
                "duration": round(dur, 3),
                "meta": dict(spec["meta"]),
            }
    print(f"Repo CC0 extra audio: {len(out)} clips, OGG bytes = {total_bytes} ({total_bytes/1024:.1f} KiB)")
    return out


def load_existing_audio():
    """Reuse already-committed CC0 clips when legacy external research folder is absent."""
    js_path = OUT_DIR / "audioClips.js"
    if not js_path.exists():
        return {}
    import re
    txt = js_path.read_text(encoding="utf-8")
    m_clips = re.search(r"export const AUDIO_CLIPS = (\{.*?\});\s*\n", txt, re.S)
    m_cred = re.search(r"export const AUDIO_CREDITS = (\{.*\});\s*$", txt, re.S)
    if not m_clips or not m_cred:
        raise RuntimeError("Could not parse existing src/generated/audioClips.js")
    raw_clips = json.loads(m_clips.group(1))
    credits = json.loads(m_cred.group(1))
    out = {}
    for cid, obj in raw_clips.items():
        out[cid] = {
            "dataUri": obj["src"],
            "bytes": len(obj["src"]),
            "duration": obj["duration"],
            "meta": credits.get(cid, {}),
        }
    return out


def process_audio():
    sources = json.loads((RESEARCH / "asset_sources.json").read_text(encoding="utf-8"))["audio_sources"]
    meta_map = {Path(s["local_raw_path"]).name: s for s in sources}
    clips = {}
    total_bytes = 0
    with tempfile.TemporaryDirectory() as td:
        for cid, (fname, ss, dur, lufs, fade) in AUDIO_SPECS.items():
            src = AUDIO_RAW / fname
            assert src.exists(), f"missing audio {src}"
            out = Path(td) / f"{cid}.ogg"
            af = f"loudnorm=I={lufs}:TP=-1.5:LRA=11"
            if fade and dur > 0.5:
                af += f",afade=t=in:st=0:d=0.12,afade=t=out:st={max(0.0, dur - 0.22):.3f}:d=0.22"
            run_ffmpeg([
                "-ss", ss, "-t", dur, "-i", src,
                "-vn", "-ac", "1", "-ar", "44100",
                "-af", af, "-c:a", "libvorbis", "-q:a", "2", out,
            ])
            data = out.read_bytes()
            total_bytes += len(data)
            m = meta_map[fname]
            clips[cid] = {
                "dataUri": "data:audio/ogg;base64," + base64.b64encode(data).decode("ascii"),
                "bytes": len(data),
                "duration": round(dur, 3),
                "meta": {
                    "title": m["title"], "author": m["author"], "license": m["license"],
                    "freesound_id": m["freesound_id"], "source_page_url": m["source_page_url"],
                    "trim": f"{ss}s + {dur}s",
                },
            }
        for cid, (data, dur, meta) in make_geiger_clicks(meta_map).items():
            total_bytes += len(data)
            clips[cid] = {
                "dataUri": "data:audio/ogg;base64," + base64.b64encode(data).decode("ascii"),
                "bytes": len(data),
                "duration": dur,
                "meta": meta,
            }
    print(f"Audio clips: {len(clips)}, raw OGG bytes = {total_bytes} ({total_bytes/1024:.1f} KiB)")
    return clips


def save_webp_b64(img, quality=84, max_side=None):
    if max_side and max(img.size) > max_side:
        r = max_side / max(img.size)
        img = img.resize((max(1, round(img.width * r)), max(1, round(img.height * r))), Image.LANCZOS)
    with tempfile.NamedTemporaryFile(suffix=".webp", delete=False) as tf:
        tmp = Path(tf.name)
    try:
        img.save(tmp, "WEBP", quality=quality, method=6)
        data = tmp.read_bytes()
    finally:
        tmp.unlink(missing_ok=True)
    return data, img.size


def process_images():
    out = {}
    credits = {}

    def add(key, img, q, meta, max_side=None):
        data, size = save_webp_b64(img, q, max_side)
        out[key] = "data:image/webp;base64," + base64.b64encode(data).decode("ascii")
        credits[key] = {**meta, "w": size[0], "h": size[1], "bytes": len(data)}
        print(f"  img {key}: {size[0]}x{size[1]} {len(data)/1024:.1f} KiB")

    img_sources = json.loads((RESEARCH / "asset_sources.json").read_text(encoding="utf-8"))["image_sources"]

    def find_cma(acc):
        for s in img_sources:
            src = s.get("source") if isinstance(s.get("source"), dict) else {}
            if src.get("accession") == acc:
                return {
                    "source": f"克利夫兰艺术博物馆开放获取（CMA Open Access）：《{src.get('title', '')}》",
                    "author": src.get("author") or "CMA 馆藏作者",
                    "license": "CC0 1.0",
                    "pageUrl": src.get("source_page_url") or f"https://clevelandart.org/art/{acc}",
                }
        return {"source": "Cleveland Museum of Art Open Access", "author": "CMA", "license": "CC0 1.0", "pageUrl": f"https://clevelandart.org/art/{acc}"}

    for i, acc in [(1, "1944.90"), (2, "1972.121"), (3, "1962.259")]:
        img = Image.open(FINAL_IMG / "gaze" / f"gaze_0{i}_woman_{'1635' if i==1 else '1550' if i==2 else '1495'}.webp").convert("RGB")
        add(f"gaze_{i}", img, 83, {**find_cma(acc), "role": "挂画凝视（古典肖像画）", "acc": acc}, 640)

    dual_defs = [
        (1, "dual_01_woman_1635", "1944.90"),
        (2, "dual_02_woman_1550", "1972.121"),
        (3, "dual_03_man_1620", "1985.143"),
    ]
    for i, stem, acc in dual_defs:
        for kind in ["normal", "horror"]:
            img = Image.open(FINAL_IMG / "dual" / f"{stem}_{kind}.webp").convert("RGB")
            add(f"dual_{i}_{kind}", img, 83, {**find_cma(acc), "role": f"光影双画面（{'正常画作' if kind=='normal' else '暗处恐怖皮，同构图加工'}）", "acc": acc}, 640)

    tex_defs = [
        ("carpet_dirty", "dirty_carpet", "Poly Haven 脏地毯纹理"),
        ("ceiling_interior", "ceiling_interior", "Poly Haven 矿棉板天花板纹理"),
        ("wallpaper_decrepit", "decrepit_wallpaper", "Poly Haven 破旧竖纹墙纸纹理（后室黄调染色基底）"),
        ("wall_plastered", "plastered_wall_04", "Poly Haven 抹灰墙面纹理"),
    ]
    for key, pid, label in tex_defs:
        img = Image.open(FINAL_IMG / "textures" / f"{key}.webp").convert("RGB")
        src = next((s for s in img_sources if pid in json.dumps(s)), {})
        add(key, img, 80, {
            "source": f"Poly Haven 材质库（{label}）",
            "author": src.get("author") or "Poly Haven contributors",
            "license": "CC0 1.0",
            "pageUrl": src.get("source_page_url") or f"https://polyhaven.com/a/{pid}",
            "role": "后室/不存在楼层墙地顶材质",
        }, 512)

    custom_jumpscares = [
        ("js_ghost", "js_ghost_woman-png_1798254164162_5bed2085.png", "白衣黑发女鬼特写（跳杀静态图）"),
        ("js_tall", "js_tall_figure-png_1798254175428_56eec0af.png", "瘦长灰皮怪物扑近（跳杀静态图）"),
        ("js_red", "js_red_dress-png_1798254189068_45b4d30a.png", "红旗袍白衣女鬼（跳杀静态图）"),
    ]
    for key, fname, label in custom_jumpscares:
        p = VIBE / fname
        if not p.exists():
            cand = sorted(VIBE.glob(fname.split("-")[0] + "*"))
            p = cand[0]
        img = Image.open(p).convert("RGB")
        w, h = img.size
        img = img.crop((0, 0, w, h - 76))
        add(key, img, 84, {"source": "为本项目原创 AI 生成恐怖图像（无第三方版权，统一暗调胶片颗粒写实风）", "author": "本项目原创生成", "license": "项目自有原创素材", "pageUrl": "local:generated-by-project", "role": label}, 1024)

    for key, prefix, label in [
        ("entity_face", "entity_face_tex", "3D 实体面部贴图（灰白女鬼脸，四周黑发纯黑边）"),
        ("entity_body", "entity_body_tex", "3D 实体躯体材质（暗色破烂织物与霉斑肌理）"),
    ]:
        p = next(VIBE.glob(prefix + "*.png"))
        img = Image.open(p).convert("RGB")
        w, h = img.size
        img = img.crop((0, 0, w, h - 76)).resize((768, 768), Image.LANCZOS)
        add(key, img, 85, {"source": "为本项目原创 AI 生成材质贴图（无第三方版权）", "author": "本项目原创生成", "license": "项目自有原创素材", "pageUrl": "local:generated-by-project", "role": label}, 768)

    total_img = sum(c["bytes"] for c in credits.values())
    print(f"Images: {len(out)}, total webp bytes = {total_img} ({total_img/1024:.1f} KiB)")
    return out, credits


# Standalone originals are bundled by esbuild as data URLs. Do not add them
# to IMAGE_ASSETS as well (that would duplicate the bytes in the HTML).
# Source: OpenAI ImageGen, generated specifically for this project by Codex.
# License: project-original artwork, as registered in ASSETS.md and src/noir.js.
# src/wetNight.js reuses lime.webp for procedural wear (project-original,
# OpenAI Codex). Tiles, rain streaks and puddles require no additional files.
FRONT_ART = {"courtyard.webp": "雨夜院落主菜单底图", "lime.webp": "旧楼灰泥表面细节"}


def check_front_art():
    for name, role in FRONT_ART.items():
        path = ROOT / "src" / "art" / name
        with Image.open(path) as image:
            if image.format != "WEBP":
                raise ValueError(f"Expected WebP: {path}")
            image.verify()
            print(role, name, image.size)


def main():
    check_front_art()
    extra_audio = process_repo_audio()
    if (RESEARCH / "asset_sources.json").exists():
        clips = process_audio()
        clips.update(extra_audio)
        imgs, img_credits = process_images()
        img_js = "// Auto-generated by scripts/prepare_assets.py — CC0 art/textures & original project images\n"
        img_js += "export const IMAGE_ASSETS = " + json.dumps(imgs, ensure_ascii=False, separators=(",", ":")) + ";\n\n"
        img_js += "export const IMAGE_CREDITS = " + json.dumps(img_credits, ensure_ascii=False, indent=2) + ";\n"
        (OUT_DIR / "imageAssets.js").write_text(img_js, encoding="utf-8")
        print("Wrote:", OUT_DIR / "imageAssets.js", len(img_js), "chars")
    else:
        # External research cache not present on this machine: keep existing CC0 audio/image assets untouched
        # and deterministically regenerate/merge the repo-contained CC0 audio slices above.
        clips = load_existing_audio()
        clips.update(extra_audio)
        print(f"External research dir not found ({RESEARCH}); reused {len(clips) - len(extra_audio)} existing inline CC0 clips.")

    audio_js = "// Auto-generated by scripts/prepare_assets.py — CC0 real recordings (see meta for attribution)\n"
    audio_js += "export const AUDIO_CLIPS = " + json.dumps(
        {k: {"src": v["dataUri"], "duration": v["duration"]} for k, v in clips.items()}, ensure_ascii=False, separators=(",", ":")
    ) + ";\n\n"
    audio_js += "export const AUDIO_CREDITS = " + json.dumps(
        {k: v["meta"] for k, v in clips.items()}, ensure_ascii=False, indent=2
    ) + ";\n"

    (OUT_DIR / "audioClips.js").write_text(audio_js, encoding="utf-8")
    print("Wrote:", OUT_DIR / "audioClips.js", len(audio_js), "chars;", len(clips), "clips")


if __name__ == "__main__":
    main()
