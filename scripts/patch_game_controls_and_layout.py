import os
import glob
import re

def patch_main_bundles():
    main_files = sorted(glob.glob("games/*/assets/main-*.js"))
    print(f"Patching {len(main_files)} main-*.js files...")
    
    patched_count = 0
    for fpath in main_files:
        with open(fpath, "r", encoding="utf-8") as fp:
            content = fp.read()
        
        orig = content
        
        # 1. Patch resolveDesign
        content = re.sub(
            r'resolveDesign\(\)\s*\{[^}]*this\.app\.platform\s*==\s*["\']desktop["\'][^}]*\}',
            'resolveDesign(){const w=window.innerWidth||document.documentElement.clientWidth,h=window.innerHeight||document.documentElement.clientHeight;this.app.platform=="desktop"&&w>=h&&w>=1100?this.design="desktop":this.design=this.orientation||(w>h?"landscape":"portrait")}',
            content
        )
        
        # 2. Patch desktopGroups.bottom.x positioning to be responsive & clamped
        content = re.sub(
            r'this\.desktopGroups\.bottom\.x\s*=\s*\([^\)]*bottomWrapper\.dimentions\.width\s*-\s*this\.desktopGroups\.bottom\.width\)\s*\*\s*\.5\s*,\s*this\.desktopGroups\.bottom\.y\s*=\s*\([^\)]*bottomWrapper\.dimentions\.height\s*-\s*this\.desktopGroups\.bottom\.height\)\s*\*\s*\.5',
            'const _bw=this._elements.bottomWrapper.dimentions.width||window.innerWidth||1280;if(this.desktopGroups.bottom.width>_bw&&_bw>0){const _sc=Math.min(1,(_bw-20)/this.desktopGroups.bottom.width);this.desktopGroups.bottom.scale.set(_sc,_sc)}else{this.desktopGroups.bottom.scale.set(1,1)}this.desktopGroups.bottom.x=Math.max(10,(_bw-this.desktopGroups.bottom.width*this.desktopGroups.bottom.scale.x)*.5),this.desktopGroups.bottom.y=(this._elements.bottomWrapper.dimentions.height-this.desktopGroups.bottom.height*this.desktopGroups.bottom.scale.y)*.5',
            content
        )
        
        # 3. Add direct pointer events to spinButton, betDecreaseButton, betIncreaseButton
        target_spin = 'this._elements.spinButton.label="spinButton"'
        if target_spin in content and 'spinButton.on("pointerdown"' not in content:
            replacement_spin = target_spin + ';this._elements.spinButton.eventMode="static";this._elements.spinButton.cursor="pointer";this._elements.spinButton.on("pointerdown",()=>this.emit("uiAction","startSpin","click"));this._elements.spinButton.on("pointertap",()=>this.emit("uiAction","startSpin","click"))'
            content = content.replace(target_spin, replacement_spin)
        
        target_bet_dec = 'this._elements.betDecreaseButton=new ti(this.uiElementsSkin.betDecreaseButton,"ui.DECREASE_BET").on(Ve.CLICK,this.buttonTriggered.bind(this))'
        if target_bet_dec in content and 'betDecreaseButton.on("pointertap"' not in content:
            replacement_bet_dec = target_bet_dec + ';this._elements.betDecreaseButton.eventMode="static";this._elements.betDecreaseButton.cursor="pointer";this._elements.betDecreaseButton.on("pointertap",()=>this.emit("uiAction","ui.DECREASE_BET","click"))'
            content = content.replace(target_bet_dec, replacement_bet_dec)

        target_bet_inc = 'this._elements.betIncreaseButton=new ti(this.uiElementsSkin.betIncreaseButton,"ui.INCREASE_BET").on(Ve.CLICK,this.buttonTriggered.bind(this))'
        if target_bet_inc in content and 'betIncreaseButton.on("pointertap"' not in content:
            replacement_bet_inc = target_bet_inc + ';this._elements.betIncreaseButton.eventMode="static";this._elements.betIncreaseButton.cursor="pointer";this._elements.betIncreaseButton.on("pointertap",()=>this.emit("uiAction","ui.INCREASE_BET","click"))'
            content = content.replace(target_bet_inc, replacement_bet_inc)

        if content != orig:
            with open(fpath, "w", encoding="utf-8") as fp:
                fp.write(content)
            patched_count += 1

    print(f"Patched {patched_count} main-*.js files.")

def patch_scratch_logics():
    scratch_files = sorted(glob.glob("games/*/assets/ScratchCardLogic-*.js"))
    print(f"Patching {len(scratch_files)} ScratchCardLogic files...")
    patched_count = 0
    for fpath in scratch_files:
        with open(fpath, "r", encoding="utf-8") as fp:
            content = fp.read()
        
        orig = content
        # Remove s===S.CLICK&& check
        content = re.sub(
            r'case\s*["\']buyCard["\']:\s*s===S\.CLICK\s*&&\s*\(this\.hideAllMenus\(\)\s*,\s*this\.triggerBuyCard\(!1\)\);break;',
            'case "buyCard":(this.hideAllMenus(),this.triggerBuyCard(!1));break;',
            content
        )
        content = re.sub(
            r'case\s*["\']startSpin["\']:\s*case\s*["\']buyCard["\']:\s*s===S\.CLICK\s*&&\s*\(this\.hideAllMenus\(\)\s*,\s*this\.triggerBuyCard\(!1\)\);break;',
            'case "startSpin":case "buyCard":(this.hideAllMenus(),this.triggerBuyCard(!1));break;',
            content
        )
        content = re.sub(
            r'case\s*([a-zA-Z0-9_]+)\.BUY_CARD:\s*case\s*([a-zA-Z0-9_]+)\.START_SPIN:\s*case\s*["\']startSpin["\']:\s*case\s*["\']buyCard["\']:\s*s===S\.CLICK\s*&&\s*\(this\.hideAllMenus\(\)\s*,\s*this\.triggerBuyCard\(!1\)\);break;',
            r'case \1.BUY_CARD:case \2.START_SPIN:case "startSpin":case "buyCard":(this.hideAllMenus(),this.triggerBuyCard(!1));break;',
            content
        )

        if content != orig:
            with open(fpath, "w", encoding="utf-8") as fp:
                fp.write(content)
            patched_count += 1
    print(f"Patched {patched_count} ScratchCardLogic files.")

def patch_base_slot_scenes():
    slot_files = sorted(glob.glob("games/*/assets/BaseSlotScene-*.js"))
    print(f"Patching {len(slot_files)} BaseSlotScene files...")
    patched_count = 0
    for fpath in slot_files:
        with open(fpath, "r", encoding="utf-8") as fp:
            content = fp.read()
        
        orig = content
        # Support case "startSpin" and remove fragile s===A.CLICK constraint
        content = re.sub(
            r'case\s*([a-zA-Z0-9_]+)\.START_SPIN:\s*s===([a-zA-Z0-9_]+)\.CLICK\?\s*\(this\.hideAllMenus\(\),this\.triggerNormalSpin\(\)\)\s*:\s*s==\2\.HOLDING&&\([^\)]*\);break;',
            r'case \1.START_SPIN:case "startSpin":(this.hideAllMenus(),this.triggerNormalSpin());break;',
            content
        )
        # Support case "ui.DECREASE_BET"
        content = re.sub(
            r'case\s*([a-zA-Z0-9_]+)\.DECREASE_BET:\s*this\.showBetSettingsMenu\(\)',
            r'case \1.DECREASE_BET:case "ui.DECREASE_BET":this.showBetSettingsMenu()',
            content
        )
        # Support case "ui.INCREASE_BET"
        content = re.sub(
            r'case\s*([a-zA-Z0-9_]+)\.INCREASE_BET:\s*this\.showBetSettingsMenu\(\)',
            r'case \1.INCREASE_BET:case "ui.INCREASE_BET":this.showBetSettingsMenu()',
            content
        )

        if content != orig:
            with open(fpath, "w", encoding="utf-8") as fp:
                fp.write(content)
            patched_count += 1
    print(f"Patched {patched_count} BaseSlotScene files.")

if __name__ == "__main__":
    patch_main_bundles()
    patch_scratch_logics()
    patch_base_slot_scenes()
