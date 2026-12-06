"""Embed the maintained Markdown policy so native mode also works from file:// and offline."""
import hashlib,json
from pathlib import Path
root=Path(__file__).resolve().parent.parent
text=(root/'NATIVE_SPEAKERS.md').read_text()
assert len(text)<1850, 'Keep native guidance within the proxy system-message budget.'
(root/'native-guidance.js').write_text('// Generated from NATIVE_SPEAKERS.md; run python tools/build-native-guidance.py after edits.\nwindow.PL_NATIVE_GUIDANCE = '+json.dumps(text,ensure_ascii=False)+';\n')
print('Native guidance:',len(text),'characters; SHA256',hashlib.sha256(text.encode()).hexdigest())
