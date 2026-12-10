import os
import glob
import re

def patch_symbols_click():
    files = sorted(glob.glob("games/*/assets/BaseSlotScene-*.js"))
    print(f"Scanning {len(files)} BaseSlotScene files...")
    
    patched = 0
    for fpath in files:
        with open(fpath, "r", encoding="utf-8") as fp:
            content = fp.read()
        
        orig = content
        
        # Regex to find:
        # this._machine.symbols.forEach(t=>{t.interactive=!0,t.on("pointerdown",()=>{if(this._gameState.state=="IDLE"||this._gameState.state=="LOOP"||this._gameState.state=="MATCH"){const e=this._machine.getSymbolCoordinate(t.column,t.row);this._gameScene.showPayout(e,t.type,t.column,this.betCalculator.getTotalBet())}})})
        pattern = r'this\._machine\.symbols\.forEach\([a-zA-Z0-9_]+\s*=>\s*\{[a-zA-Z0-9_]+\.interactive\s*=\s*!0\s*,\s*[a-zA-Z0-9_]+\.on\(["\']pointerdown["\'][^}]+showPayout\([^}]+\}\)\s*\}\s*\)\s*\}\)'
        replacement = 'this._machine.symbols.forEach(t=>{t.interactive=!0;t.eventMode="static";t.cursor="pointer";const _sh=()=>{if(!this._machine.isSpinning){const e=this._machine.getSymbolCoordinate(t.column,t.row);this._gameScene.showPayout(e,t.type,t.column,this.betCalculator.getTotalBet())}};t.on("pointerdown",_sh);t.on("pointertap",_sh)})'
        
        new_content, count = re.subn(pattern, replacement, content)
        if count == 0:
            # Try alternate match
            alt_pattern = r'this\._machine\.symbols\.forEach\([a-zA-Z0-9_]+\s*=>\s*\{[^}]+showPayout\([^}]+\}\s*\}\s*\)\s*\}\)'
            new_content, count = re.subn(alt_pattern, replacement, content)
            
        if count > 0 and new_content != orig:
            with open(fpath, "w", encoding="utf-8") as fp:
                fp.write(new_content)
            patched += 1

    print(f"Successfully patched symbol click in {patched} BaseSlotScene files.")

if __name__ == "__main__":
    patch_symbols_click()
