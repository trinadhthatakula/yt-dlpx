"""Download and conversion presets shared by the app and browser UI."""

VIDEO_FORMATS   = ["MP4 (H.264)", "MKV (Best)", "WEBM (VP9)", "MP4 (Best Quality)"]
AUDIO_FORMATS   = ["MP3 (320k)", "MP3 (192k)", "AAC (Best)", "FLAC (Lossless)", "WAV", "OGG"]

DOWNLOAD_FORMAT_MAP = {
    "MP4 (H.264)":       {"format": "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best", "merge_output_format": "mp4"},
    "MKV (Best)":        {"format": "bestvideo+bestaudio/best",                                  "merge_output_format": "mkv"},
    "WEBM (VP9)":        {"format": "bestvideo[ext=webm]+bestaudio[ext=webm]/best[ext=webm]/best","merge_output_format": "webm"},
    "MP4 (Best Quality)":{"format": "bestvideo+bestaudio/best",                                  "merge_output_format": "mp4"},
    "MP3 (320k)":        {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "320"}]},
    "MP3 (192k)":        {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}]},
    "AAC (Best)":        {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "aac"}]},
    "FLAC (Lossless)":   {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "flac"}]},
    "WAV":               {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}]},
    "OGG":               {"format": "bestaudio/best", "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "vorbis"}]},
}

QUALITY_MAP = {
    "Best Available": "",
    "4K (2160p)":     "[height<=2160]",
    "1080p":          "[height<=1080]",
    "720p":           "[height<=720]",
    "480p":           "[height<=480]",
    "360p":           "[height<=360]",
    "240p":           "[height<=240]",
}

CONVERT_FORMAT_MAP = {
    # ── Video ──
    "MP4 (H.264)":    {"ext": "mp4",  "args": ["-c:v", "libx264",   "-c:a", "aac",       "-preset", "fast", "-movflags", "+faststart"]},
    "MP4 (H.265)":    {"ext": "mp4",  "args": ["-c:v", "libx265",   "-c:a", "aac",       "-preset", "fast", "-movflags", "+faststart"]},
    "MKV (copy)":     {"ext": "mkv",  "args": ["-c:v", "copy",      "-c:a", "copy"]},
    "WEBM (VP9)":     {"ext": "webm", "args": ["-c:v", "libvpx-vp9","-c:a", "libopus",   "-b:v", "0", "-crf", "30"]},
    "MOV":            {"ext": "mov",  "args": ["-c:v", "copy",      "-c:a", "copy"]},
    "AVI":            {"ext": "avi",  "args": ["-c:v", "libxvid",   "-c:a", "libmp3lame"]},
    "GIF":            {"ext": "gif",  "args": ["-vf",  "fps=15,scale=480:-1:flags=lanczos", "-loop", "0"]},
    # ── Audio ──
    "MP3 (320k)":     {"ext": "mp3",  "args": ["-vn", "-c:a", "libmp3lame", "-b:a", "320k"]},
    "MP3 (192k)":     {"ext": "mp3",  "args": ["-vn", "-c:a", "libmp3lame", "-b:a", "192k"]},
    "MP3 (128k)":     {"ext": "mp3",  "args": ["-vn", "-c:a", "libmp3lame", "-b:a", "128k"]},
    "AAC (256k)":     {"ext": "aac",  "args": ["-vn", "-c:a", "aac",        "-b:a", "256k"]},
    "FLAC":           {"ext": "flac", "args": ["-vn", "-c:a", "flac"]},
    "WAV":            {"ext": "wav",  "args": ["-vn", "-c:a", "pcm_s16le"]},
    "OGG":            {"ext": "ogg",  "args": ["-vn", "-c:a", "libvorbis",  "-q:a", "6"]},
    "OPUS":           {"ext": "opus", "args": ["-vn", "-c:a", "libopus",    "-b:a", "128k"]},
}

CONVERT_FORMAT_GROUPS = {
    "Video": ["MP4 (H.264)", "MP4 (H.265)", "MKV (copy)", "WEBM (VP9)", "MOV", "AVI", "GIF"],
    "Audio": ["MP3 (320k)", "MP3 (192k)", "MP3 (128k)", "AAC (256k)", "FLAC", "WAV", "OGG", "OPUS"],
}
