#!/usr/bin/env python3
from datetime import datetime
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent
out = root / "src" / "shared" / "build-info.ts"
build_id = datetime.now().strftime("%Y%m%d%H%M%S")
out.write_text(f"export const APP_BUILD_ID = '{build_id}';\n", encoding="utf-8")
print(f"Stamped APP_BUILD_ID={build_id}")
