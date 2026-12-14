import { colorSchemeDark, colorSchemeLight, themeQuartz } from "ag-grid-community";
import { useEffect, useState } from "react";
import { fontFamilyCss, fontSizeOf, headerHeightOf, type GridSettings } from "./settings";

/** VS Code puts `vscode-light` / `vscode-dark` / `vscode-high-contrast` on <body> and updates it on theme change. */
export function useIsDarkTheme(): boolean {
    const read = () => !document.body.classList.contains("vscode-light") && !document.body.classList.contains("vscode-high-contrast-light");
    const [dark, setDark] = useState(read);
    useEffect(() => {
        const observer = new MutationObserver(() => setDark(read()));
        observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
        return () => observer.disconnect();
    }, []);
    return dark;
}

/** AG Grid theme driven by the VS Code theme colors (tuned for dark themes first). */
export function createGridTheme(dark: boolean, settings: GridSettings) {
    return themeQuartz
        .withPart(dark ? colorSchemeDark : colorSchemeLight)
        .withParams({
            backgroundColor: "var(--vscode-editor-background)",
            foregroundColor: "var(--vscode-editor-foreground)",
            chromeBackgroundColor: "var(--vscode-editor-background)",
            headerBackgroundColor: "var(--vscode-editor-background)",
            headerTextColor: "var(--vscode-editor-foreground)",
            borderColor: "var(--vscode-editorGroup-border, rgba(128, 128, 128, 0.25))",
            rowHoverColor: "var(--vscode-list-hoverBackground)",
            selectedRowBackgroundColor: "var(--vscode-list-inactiveSelectionBackground)",
            accentColor: "var(--vscode-focusBorder)",
            oddRowBackgroundColor: "transparent",
            menuBackgroundColor: "var(--vscode-editorWidget-background)",
            inputBackgroundColor: "var(--vscode-input-background)",
            fontFamily: "var(--vscode-font-family)",
            fontSize: fontSizeOf(settings),
            cellFontFamily: fontFamilyCss(settings.fontFamily),
            headerFontWeight: 600,
            rowHeight: settings.rowHeight,
            headerHeight: headerHeightOf(settings),
            // checkboxes like the original extension: dark filled boxes, a plain check mark when selected
            checkboxSize: 16,
            checkboxBorderRadius: 3,
            checkboxUncheckedBackgroundColor: "var(--vscode-checkbox-background, #313131)",
            checkboxUncheckedBorderColor: "var(--vscode-checkbox-border, #3c3c3c)",
            checkboxCheckedBackgroundColor: "var(--vscode-checkbox-background, #313131)",
            checkboxCheckedBorderColor: "var(--vscode-checkbox-border, #3c3c3c)",
            checkboxCheckedShapeColor: "var(--vscode-checkbox-foreground, var(--vscode-editor-foreground))",
            checkboxIndeterminateBackgroundColor: "var(--vscode-checkbox-background, #313131)",
            checkboxIndeterminateBorderColor: "var(--vscode-checkbox-border, #3c3c3c)",
            checkboxIndeterminateShapeColor: "var(--vscode-checkbox-foreground, var(--vscode-editor-foreground))",
            spacing: 6,
            cellHorizontalPadding: 10,
            wrapperBorder: false,
            wrapperBorderRadius: 0,
            rowBorder: settings.border === "horizontal" || settings.border === "all",
            columnBorder: settings.border === "vertical" || settings.border === "all",
            headerColumnBorder: settings.border === "vertical" || settings.border === "all",
            browserColorScheme: dark ? "dark" : "light",
        });
}
