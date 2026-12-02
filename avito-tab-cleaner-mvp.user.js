// ==UserScript==
// @name         Avito DraftJS Cleaner & Promo Skipper (MVP)
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Очистка устаревших текстовых блоков в Draft.js + автоматический сброс цен/услуг и закрытие вкладки
// @match        https://www.avito.ru/*
// @grant        GM_closeTab
// @grant        window.close
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    // Ключевые слова для удаления устаревших абзацев при миграции товарной базы
    const STOP_WORDS = [
        'Старый_Город',
        'Старый_Магазин',
        'Старый_Адрес'
    ];

    const url = window.location.href;

    // Вспомогательная функция закрытия вкладки
    function forceCloseTab() {
        try {
            if (typeof GM_closeTab === 'function') GM_closeTab();
            else window.close();
        } catch(e) {
            window.close();
        }
    }

    // ==========================================
    // 1. СЦЕНАРИЙ: ЭКРАНЫ ДОП. УСЛУГ И CPX-ПРОМО
    // ==========================================
    if (url.includes('cpxpromo') || url.includes('vas') || url.includes('payment')) {
        let promoInterval = setInterval(() => {
            // Шаг 1: Ищем крестик очистки возле поля цены просмотра
            const closeIcons = Array.from(document.querySelectorAll('button, svg, span, div[role="button"]'));
            const clearCross = closeIcons.find(el => {
                const label = (el.getAttribute('aria-label') || '').toLowerCase();
                const text = (el.innerText || '').trim();
                const parentText = (el.parentElement?.innerText || '');
                return label.includes('очистить') || label.includes('удалить') || text === '×' || text === '✕' || (parentText.includes('Цена просмотра') && (text === 'X' || text === 'х'));
            });

            if (clearCross) {
                clearCross.click();
            }

            // Шаг 2: Ищем кнопки движения вперед
            const buttons = Array.from(document.querySelectorAll('button, div[role="button"], a'));

            // Кнопка "Продолжить с минимальной ценой"
            const continueMinBtn = buttons.find(b => {
                const t = (b.innerText || '').trim().toLowerCase();
                return t.includes('продолжить с минимальной ценой');
            });

            if (continueMinBtn) {
                continueMinBtn.focus();
                continueMinBtn.click();
                return;
            }

            // Кнопка "Продолжить без услуг"
            const continueNoVasBtn = buttons.find(b => {
                const t = (b.innerText || '').trim().toLowerCase();
                return t.includes('продолжить без услуг') || t.includes('без услуг') || t.includes('пропустить');
            });

            if (continueNoVasBtn) {
                continueNoVasBtn.focus();
                continueNoVasBtn.click();

                // Финал цепочки: после нажатия закрываем вкладку
                clearInterval(promoInterval);
                setTimeout(forceCloseTab, 2500);
            }
        }, 500);

        return;
    }

    // ==========================================
    // 2. СЦЕНАРИЙ: РЕДАКТИРОВАНИЕ ТЕКСТА ОБЪЯВЛЕНИЯ
    // ==========================================
    if (!url.includes('edit') && !url.includes('additem')) return;

    let isDone = false;

    const mainTimer = setInterval(() => {
        if (isDone) return;

        const ed = document.querySelector('div.public-DraftEditor-content[contenteditable="true"]');
        if (!ed) return;

        const text = ed.innerText || '';
        if (STOP_WORDS.some(word => text.includes(word))) {
            isDone = true;
            clearInterval(mainTimer);
            cleanViaDraftFiber(ed);
        }
    }, 500);

    function cleanViaDraftFiber(ed) {
        const fiberKey = Object.keys(ed).find(k => k.startsWith('__reactFiber'));
        let fiber = ed[fiberKey];
        let editorComponent = null;

        while (fiber) {
            if (fiber.stateNode && fiber.stateNode.props && fiber.stateNode.props.editorState) {
                editorComponent = fiber.stateNode;
                break;
            }
            fiber = fiber.return;
        }

        if (!editorComponent || !editorComponent.props.onChange) return;

        const editorState = editorComponent.props.editorState;
        const contentState = editorState.getCurrentContent();
        const blockMap = contentState.getBlockMap();

        const newBlockMap = blockMap.filter(block => {
            const blockText = block.getText() || '';
            const shouldRemove = STOP_WORDS.some(word => blockText.includes(word));
            return !shouldRemove;
        });

        const newContentState = contentState.merge({
            blockMap: newBlockMap,
            selectionAfter: contentState.getSelectionAfter()
        });

        const EditorState = editorState.constructor;
        const newEditorState = EditorState.push(editorState, newContentState, 'remove-range');
        editorComponent.props.onChange(newEditorState);

        setTimeout(() => {
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });

            setTimeout(() => {
                const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
                const saveBtn = buttons.find(b => {
                    const txt = (b.innerText || '').trim().toLowerCase();
                    return txt === 'сохранить изменения' || txt.includes('сохранить изменения');
                }) || document.querySelector('button[data-marker="publish-button"], button[type="submit"]');

                if (saveBtn) {
                    saveBtn.scrollIntoView({ block: 'center' });
                    saveBtn.focus();
                    saveBtn.click();

                    // Если открылась страница услуг — сработает блок 1, иначе закрываем вкладку через 4 сек
                    setTimeout(() => {
                        if (!window.location.href.includes('cpxpromo') && !window.location.href.includes('vas')) {
                            forceCloseTab();
                        }
                    }, 4000);
                }
            }, 800);
        }, 1200);
    }
})();
