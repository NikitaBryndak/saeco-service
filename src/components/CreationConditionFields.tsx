"use client";

import { useId } from "react";
import { LIMITS, MISSING_ACCESSORIES, MISSING_ACCESSORY_LABELS } from "@/config/repair";

export default function CreationConditionFields({ photo }: { photo?: "optional" | "required" }) {
    const id = useId();
    return (
        <>
            <div className="fld f2">
                <label htmlFor={`${id}-damage`}>Пошкодження та дефекти <span className="mute">(необов’язково)</span></label>
                <textarea id={`${id}-damage`} name="intakeNote" className="in" rows={2} maxLength={LIMITS.note.max} />
            </div>
            <fieldset className="fld f2 intake-parts">
                <legend>Відсутнє в комплекті <span className="mute">(необов’язково)</span></legend>
                <div className="row wrapf">
                    {MISSING_ACCESSORIES.map((item) => <label key={item} className="chk"><input type="checkbox" name="missingAccessories" value={item} /> {MISSING_ACCESSORY_LABELS[item]}</label>)}
                </div>
            </fieldset>
            {photo && <div className="fld f2">
                <label htmlFor={`${id}-photo`}>Фото апарата {photo === "optional" && <span className="mute">(необов’язково)</span>}</label>
                <input id={`${id}-photo`} type="file" name="file" className="in intake-photo" accept="image/*" required={photo === "required"} />
            </div>}
        </>
    );
}
