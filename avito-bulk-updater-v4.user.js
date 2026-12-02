// ==UserScript==
// @name         Avito Pro: Массовое обновление описаний v4.2
// @namespace    http://tampermonkey.net/
// @version      4.2
// @description  Обход активных объявлений, умная вставка верхнего/нижнего блока через Draft.js Fiber, мин. цена просмотра и автопропуск услуг
// @match        https://www.avito.ru/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // === 1. КОНФИГУРАЦИЯ ШАБЛОННЫХ БЛОКОВ ТЕКСТА ===
    const NEW_HEADER_BLOCKS = [
        '✅ Состояние — абсолютно новый, оригинал',
        '💬 Нужен другой размер или цвет? Напишите нам в чат — менеджер подберёт вариант под ваши параметры.'
    ];

    const NEW_FOOTER_BLOCKS = [
        '🏪 Примерить и забрать самовывозом можно ежедневно в наших магазинах:',
        '📌 Магазин №1 — Адрес 1 (с 10:00 до 19:00)',
        '📌 Магазин №2 — Адрес 2 (с 10:00 до 22:00)',
        '🚚 Быстрая доставка по всей РФ:',
        'Отправим в день заказа через Авито Доставку (СДЭК, 5Post) или напрямую ТК.',
        '💬 Напишите в сообщения нужные параметры для подбора — проконсультируем, поможем с замерами и снимем фото/видео обзор перед отправкой!'
    ];

    // Маркеры старого подвала, который нужно вырезать перед вставкой нового
    const LEGACY_FOOTER_MARKERS = [
        'Примерить и забрать самовывозом',
        'Магазин экипировки в',
        'Розничные магазины в'
    ];

    const MIN_DELAY = 3500;
    const MAX_DELAY = 6000;

    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const randDelay = () => Math.floor(Math.random() * (MAX_DELAY - MIN_DELAY + 1)) + MIN_DELAY;

    const getState = () => JSON.parse(localStorage.getItem('avito_bulk_state') || '{"running":false,"queue":[],"done":[],"count":0,"listUrl":"https://www.avito.ru/pro/items"}');
    const setState = (st) => localStorage.setItem('avito_bulk_state', JSON.stringify(st));

    function updateStatusText(msg) {
        const el = document.getElementById('ab-log');
        if (el) el.textContent = msg;
        console.log('[AvitoBulk]', msg);
    }

    // =========================================================================
    // 2. ЕДИНЫЙ ФОНОВЫЙ НАБЛЮДАТЕЛЬ ЗА ЭКРАНАМИ УСЛУГ, ЦЕНЫ ПРОСМОТРА И РЕДИРЕКТОМ
    // =========================================================================
    let isClickingPromo = false;

    setInterval(() => {
        const st = getState();
        if (!st.running || isClickingPromo) return;

        const curUrl = window.location.href;

        // А) Если Авито перекинул на пустой экран /pro/performance после сохранения — возвращаемся в список
        if (curUrl.includes('/pro/performance')) {
            isClickingPromo = true;
            updateStatusText('Редирект из /pro/performance в список...');
            setTimeout(() => {
                window.location.href = st.listUrl || 'https://www.avito.ru/pro/items';
            }, 1500);
            return;
        }

        // Б) Не трогаем кнопки на странице самого редактора или списка объявлений
        if (curUrl.includes('/items/edit/') || curUrl.includes('/pro/items') || curUrl.includes('/profile/items')) {
            return;
        }

        // В) Ищем крестик очистки возле "Цена просмотра"
        const closeIcons = Array.from(document.querySelectorAll('button, svg, span, div[role="button"]'));
        const clearCross = closeIcons.find(el => {
            if (el.offsetParent === null) return false;
            const label = (el.getAttribute('aria-label') || '').toLowerCase();
            const text = (el.innerText || '').trim();
            const parentText = (el.parentElement?.innerText || '');
            return label.includes('очистить') || label.includes('удалить') ||
                   (parentText.includes('Цена просмотра') && (text === '×' || text === '✕' || text === 'X' || text === 'х'));
        });

        if (clearCross) {
            clearCross.click();
        }

        // Г) Ищем кнопки "Продолжить с минимальной ценой" или "Продолжить без услуг"
        const buttons = Array.from(document.querySelectorAll('button, div[role="button"], a'));

        const continueMinBtn = buttons.find(b => {
            if (b.offsetParent === null || b.disabled) return false;
            const t = (b.innerText || '').trim().toLowerCase();
            return t.includes('продолжить с минимальной ценой');
        });

        if (continueMinBtn) {
            isClickingPromo = true;
            updateStatusText('Жму «Продолжить с минимальной ценой»...');
            continueMinBtn.focus();
            continueMinBtn.click();
            setTimeout(() => { isClickingPromo = false; }, 2000);
            return;
        }

        const continueNoVasBtn = buttons.find(b => {
            if (b.offsetParent === null || b.disabled) return false;
            const t = (b.innerText || '').trim().toLowerCase();
            return t === 'продолжить без услуг' || t.includes('продолжить без услуг') || t.includes('без услуг');
        });

        if (continueNoVasBtn) {
            isClickingPromo = true;
            updateStatusText('Жму «Продолжить без услуг»...');
            continueNoVasBtn.focus();
            continueNoVasBtn.click();

            setTimeout(() => {
                isClickingPromo = false;
                window.location.href = st.listUrl || 'https://www.avito.ru/pro/items';
            }, 2500);
        }
    }, 700);

    // =========================================================================
    // 3. ПАНЕЛЬ УПРАВЛЕНИЯ
    // =========================================================================
    function renderUI() {
        if (document.getElementById('ab-bulk-ui')) return;
        const st = getState();

        const box = document.createElement('div');
        box.id = 'ab-bulk-ui';
        box.style.cssText = `
            position: fixed; bottom: 20px; right: 20px; z-index: 999999;
            background: #181818; color: #fff; padding: 14px; border-radius: 10px;
            box-shadow: 0 6px 20px rgba(0,0,0,0.5); font-family: sans-serif; font-size: 13px;
            width: 290px; border: 1px solid #333;
        `;

        box.innerHTML = `
            <div style="font-weight:bold; color:#ff6b00; margin-bottom:6px;">Avito Pro: Авто-обновление v4.2</div>
            <div id="ab-status" style="margin-bottom:6px; color:#ccc; line-height:1.4;">
                Обработано: <b>${st.count}</b> | В очереди: <b>${st.queue.length}</b><br>
                Статус: <span style="color:${st.running ? '#4caf50' : '#ff9800'}">${st.running ? 'В РАБОТЕ' : 'НА ПАУЗЕ'}</span>
            </div>
            <div id="ab-log" style="margin-bottom:10px; color:#4fc3f7; font-size:11px; min-height:14px;">Ожидание...</div>
            <div style="display:flex; gap:6px; margin-bottom:6px;">
                <button id="ab-start" style="flex:1; padding:7px; background:#2e7d32; color:#fff; border:none; border-radius:5px; cursor:pointer; font-weight:bold;">▶ Старт</button>
                <button id="ab-stop" style="flex:1; padding:7px; background:#c62828; color:#fff; border:none; border-radius:5px; cursor:pointer; font-weight:bold;">⏸ Стоп</button>
            </div>
            <button id="ab-reset" style="width:100%; padding:5px; background:#333; color:#aaa; border:1px solid #444; border-radius:5px; cursor:pointer; font-size:11px;">Сбросить счётчик и историю</button>
        `;

        document.body.appendChild(box);

        document.getElementById('ab-start').onclick = () => {
            const cur = getState();
            cur.running = true;
            if (window.location.href.includes('/items')) {
                cur.listUrl = window.location.href;
            }
            setState(cur);
            location.reload();
        };

        document.getElementById('ab-stop').onclick = () => {
            const cur = getState();
            cur.running = false;
            setState(cur);
            document.getElementById('ab-status').innerHTML = `Обработано: <b>${cur.count}</b> | Статус: <span style="color:#ff9800">ОСТАНОВЛЕНО</span>`;
            updateStatusText('Остановлено пользователем');
        };

        document.getElementById('ab-reset').onclick = () => {
            if (confirm('Сбросить список уже пройденных объявлений?')) {
                setState({ running: false, queue: [], done: [], count: 0, listUrl: 'https://www.avito.ru/pro/items' });
                location.reload();
            }
        };
    }

    // =========================================================================
    // 4. СЦЕНАРИЙ: СТРАНИЦА СПИСКА ОБЪЯВЛЕНИЙ (/pro/items или /profile...)
    // =========================================================================
    async function handleListPage() {
        const st = getState();
        if (!st.running) return;

        st.listUrl = window.location.href;
        setState(st);

        updateStatusText('Собираю объявления со страницы...');
        await sleep(3000);

        const links = Array.from(document.querySelectorAll('a[href*="/items/"]'));
        const idsOnPage = new Set();

        links.forEach(a => {
            const match = a.href.match(/_(\d{8,12})(?:\?|$)/) || a.href.match(/\/items\/(?:edit\/)?(\d{8,12})/);
            if (match && match[1]) {
                idsOnPage.add(match[1]);
            }
        });

        idsOnPage.forEach(id => {
            if (!st.done.includes(id) && !st.queue.includes(id)) {
                st.queue.push(id);
            }
        });

        if (st.queue.length > 0) {
            const nextId = st.queue[0];
            setState(st);
            updateStatusText(`Открываю #${nextId}...`);
            window.location.href = `https://www.avito.ru/items/edit/${nextId}`;
            return;
        }

        const nextBtn = document.querySelector('[data-marker="pagination-button/nextPage"], a[aria-label*="Следующая"], button[aria-label*="Следующая"]');
        if (nextBtn && !nextBtn.disabled) {
            updateStatusText('Перехожу на следующую страницу...');
            nextBtn.click();
            setTimeout(handleListPage, 4000);
        } else {
            st.running = false;
            setState(st);
            alert(`🎉 Готово! Все объявления обработаны. Всего обновлено: ${st.count}`);
        }
    }

    // =========================================================================
    // 5. СЦЕНАРИЙ: РЕДАКТИРОВАНИЕ ЧЕРЕЗ DRAFT.JS FIBER
    // =========================================================================
    function buildUpdatedDraftBlocks(blockMap) {
        const templateBlock = blockMap.first();
        const BlockConstructor = templateBlock.constructor;
        const OrderedMapConstructor = blockMap.constructor;

        const makeBlock = (textStr, idx) => {
            const uniqueKey = 'ab' + idx + '_' + Math.random().toString(36).substring(2, 7);
            if (typeof templateBlock.merge === 'function') {
                return templateBlock.merge({
                    key: uniqueKey,
                    type: 'unstyled',
                    text: textStr,
                    characterList: templateBlock.getCharacterList().slice(0, 0)
                });
            }
            return new BlockConstructor({ key: uniqueKey, type: 'unstyled', text: textStr });
        };

        let skipFooter = false;
        let skipPlusBlock = false;
        const cleanExistingBlocks = [];
        let extraCounter = 800;

        blockMap.forEach((block) => {
            const t = (block.getText() || '').trim();

            // 1. Отсекаем старый подвал до конца описания
            if (
                LEGACY_FOOTER_MARKERS.some(marker => t.includes(marker)) ||
                /ЗВОНИТЕ\s+или\s+ПИШИТЕ\s+прямо\s+сейчас/i.test(t)
            ) {
                skipFooter = true;
                return;
            }
            if (skipFooter) return;

            // 2. Отсекаем уже вставленный новый верхний блок (при повторном прогоне)
            if (t.includes('Состояние — абсолютно новый, оригинал') ||
                t.includes('Нужен другой размер или цвет? Напишите нам в чат')) {
                return;
            }

            // 3. Убираем дубль про состояние в середине, оставляя сертификацию/страну
            if (/^Состояние\s*—\s*абсолютно\s*нов/i.test(t)) {
                const tail = t.replace(/^Состояние\s*—\s*абсолютно\s*нов[^,.]*[,.]?\s*(?:100%\s*оригинал(?:\s*\(честный\s*знак\))?[,.]?\s*)?/i, '').trim();
                if (tail.length > 3) {
                    cleanExistingBlocks.push(makeBlock(tail.charAt(0).toUpperCase() + tail.slice(1), extraCounter++));
                }
                return;
            }

            // 4. Отсекаем разделители и старые рекламные вставки
            if (/^[+=]{4,}/.test(t)) {
                return;
            }
            if (t.includes('Почему клиенты выбирают именно нас')) {
                skipPlusBlock = true;
                return;
            }
            if (skipPlusBlock) {
                if (t === '') skipPlusBlock = false;
                return;
            }

            // 5. Отсекаем лишние разделители
            if (/РАЗМЕРЫ\s*УТОЧНЯЙТЕ/i.test(t) || t === '---') {
                return;
            }

            cleanExistingBlocks.push(block);
        });

        // Чистим пустые блоки по краям
        while (cleanExistingBlocks.length > 0 && cleanExistingBlocks[0].getText().trim() === '') {
            cleanExistingBlocks.shift();
        }
        while (cleanExistingBlocks.length > 0 && cleanExistingBlocks[cleanExistingBlocks.length - 1].getText().trim() === '') {
            cleanExistingBlocks.pop();
        }

        // 6. Ищем точку вставки верхнего блока (ПЕРЕД заголовками списков)
        let insertIndex = -1;
        const markerIdx = cleanExistingBlocks.findIndex(b => {
            const txt = b.getText().trim();
            return /^(?:🚀\s*)?Особенности:?$/i.test(txt) ||
                   /^(?:✅\s*)?(?:Основные\s+)?характеристики:?$/i.test(txt) ||
                   /^Что\s+внутри\s+и\s+снаружи:?$/i.test(txt);
        });

        if (markerIdx !== -1) {
            insertIndex = markerIdx;
        } else {
            const firstEmptyIdx = cleanExistingBlocks.findIndex(b => b.getText().trim() === '');
            if (firstEmptyIdx !== -1) {
                insertIndex = firstEmptyIdx + 1;
            } else if (cleanExistingBlocks.length <= 3) {
                insertIndex = cleanExistingBlocks.length;
            } else {
                insertIndex = 3;
            }
        }

        // 7. Собираем итоговый список блоков
        const finalBlocksList = [];
        let counter = 1;

        const beforeBlocks = cleanExistingBlocks.slice(0, insertIndex);
        const afterBlocks = cleanExistingBlocks.slice(insertIndex);

        beforeBlocks.forEach(b => finalBlocksList.push(b));
        if (beforeBlocks.length > 0 && beforeBlocks[beforeBlocks.length - 1].getText().trim() !== '') {
            finalBlocksList.push(makeBlock('', counter++));
        }

        NEW_HEADER_BLOCKS.forEach(line => {
            finalBlocksList.push(makeBlock(line, counter++));
        });

        if (afterBlocks.length > 0) {
            if (afterBlocks[0].getText().trim() !== '') {
                finalBlocksList.push(makeBlock('', counter++));
            }
            afterBlocks.forEach(b => finalBlocksList.push(b));
        }

        if (finalBlocksList.length > 0 && finalBlocksList[finalBlocksList.length - 1].getText().trim() !== '') {
            finalBlocksList.push(makeBlock('', counter++));
        }
        NEW_FOOTER_BLOCKS.forEach(line => {
            finalBlocksList.push(makeBlock(line, counter++));
        });

        const entries = finalBlocksList.map(b => [b.getKey(), b]);
        return new OrderedMapConstructor(entries);
    }

    function applyChangesViaDraftFiber(ed, currentId) {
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

        if (!editorComponent || !editorComponent.props.onChange) {
            updateStatusText('ОШИБКА: Не найден Draft.js editorComponent!');
            return;
        }

        const editorState = editorComponent.props.editorState;
        const contentState = editorState.getCurrentContent();
        const blockMap = contentState.getBlockMap();

        if (blockMap.size === 0) return;

        updateStatusText('Обновляю описание через Draft.js Fiber...');
        const newBlockMap = buildUpdatedDraftBlocks(blockMap);

        const newContentState = contentState.merge({
            blockMap: newBlockMap,
            selectionAfter: contentState.getSelectionAfter()
        });

        const EditorState = editorState.constructor;
        const newEditorState = EditorState.push(editorState, newContentState, 'insert-fragment');
        editorComponent.props.onChange(newEditorState);

        setTimeout(() => {
            updateStatusText('Прокручиваю вниз до кнопки сохранения...');
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });

            setTimeout(() => {
                const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
                const saveBtn = buttons.find(b => {
                    const txt = (b.innerText || '').trim().toLowerCase();
                    return txt === 'сохранить изменения' || txt.includes('сохранить изменения');
                }) || document.querySelector('button[data-marker="publish-button"], button[type="submit"]');

                if (saveBtn) {
                    updateStatusText('Жму «Сохранить изменения»...');
                    saveBtn.scrollIntoView({ block: 'center' });
                    saveBtn.focus();
                    saveBtn.click();

                    if (currentId) {
                        const freshState = getState();
                        freshState.queue = freshState.queue.filter(item => item !== currentId);
                        if (!freshState.done.includes(currentId)) {
                            freshState.done.push(currentId);
                            freshState.count += 1;
                        }
                        setState(freshState);
                    }

                    setTimeout(() => {
                        const curUrl = window.location.href;
                        const hasNoVasBtn = Array.from(document.querySelectorAll('button, div[role="button"]'))
                            .some(b => /продолжить\s*(?:без\s*услуг|с\s*минимальной)/i.test(b.innerText || ''));

                        if (!hasNoVasBtn && !curUrl.includes('cpxpromo') && !curUrl.includes('vas') && !curUrl.includes('payment')) {
                            const stNow = getState();
                            window.location.href = stNow.listUrl || 'https://www.avito.ru/pro/items';
                        }
                    }, randDelay());
                } else {
                    const st = getState();
                    st.running = false;
                    setState(st);
                    updateStatusText('ОШИБКА: Кнопка «Сохранить изменения» не найдена!');
                }
            }, 1200);
        }, 1200);
    }

    // === ЗАПУСК ===
    setTimeout(() => {
        renderUI();
        const curUrl = window.location.href;

        if (curUrl.includes('/pro/items') || curUrl.includes('/profile')) {
            handleListPage();
            return;
        }

        if (curUrl.includes('/items/edit/') || curUrl.includes('/additem')) {
            const st = getState();
            if (!st.running) return;

            const idMatch = window.location.pathname.match(/\/items\/edit\/(\d+)/);
            const currentId = idMatch ? idMatch[1] : null;

            let isDone = false;
            updateStatusText('Ищу редактор Draft.js...');

            const mainTimer = setInterval(() => {
                if (isDone) return;
                const ed = document.querySelector('div.public-DraftEditor-content[contenteditable="true"]');
                if (!ed) return;

                const text = (ed.innerText || '').trim();
                if (text.length > 5) {
                    isDone = true;
                    clearInterval(mainTimer);
                    applyChangesViaDraftFiber(ed, currentId);
                }
            }, 500);
        }
    }, 1500);
})();
