import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface MenuItem {
    label: string;
    icon?: string;
    shortcut?: string;
    disabled?: boolean;
    onClick?: () => void;
    /** a separator line before this item */
    separator?: boolean;
    children?: MenuItem[];
}

interface Props {
    x: number;
    y: number;
    items: MenuItem[];
    onClose: () => void;
}

/** Right-click menu of the grid; keeps itself inside the window. */
export function ContextMenu({ x, y, items, onClose }: Props) {
    const ref = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState({ x, y });
    const [open, setOpen] = useState<number | null>(null);

    useLayoutEffect(() => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        setPos({
            x: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)),
            y: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)),
        });
    }, [x, y]);

    useEffect(() => {
        const onDown = (event: MouseEvent) => ref.current && !ref.current.contains(event.target as globalThis.Node) && onClose();
        const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
        const timer = setTimeout(() => document.addEventListener("mousedown", onDown));
        document.addEventListener("keydown", onKey);
        window.addEventListener("blur", onClose);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
            window.removeEventListener("blur", onClose);
        };
    }, [onClose]);

    const render = (list: MenuItem[], nested: boolean) => list.map((item, index) => (
        <div key={item.label} className="ctx-item-wrap" onMouseEnter={() => !nested && setOpen(item.children ? index : null)}>
            {item.separator && <div className="ctx-separator" />}
            <button
                className="menu-item ctx-item"
                disabled={item.disabled}
                onClick={() => {
                    if (item.children) { setOpen(index); return; }
                    item.onClick?.();
                    onClose();
                }}
            >
                <i className={`codicon codicon-${item.icon || "blank"}`} />
                <span className="ctx-label">{item.label}</span>
                {item.shortcut && <span className="ctx-shortcut">{item.shortcut}</span>}
                {item.children && <i className="codicon codicon-chevron-right" />}
            </button>
            {item.children && open === index && !nested && (
                <div className="menu ctx-menu ctx-submenu">{render(item.children, true)}</div>
            )}
        </div>
    ));

    return (
        <div ref={ref} className="menu ctx-menu" style={{ position: "fixed", left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
            {render(items, false)}
        </div>
    );
}
