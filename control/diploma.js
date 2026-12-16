// Editable front matter based on pages 27–30 of the supplied university standard.
export function diplomaTitleXml(settings) {
    const escape = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const blank = '________________________';
    const field = value => escape(value || blank);
    const pageBreak = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:bottom="1134" w:left="1701" w:right="1134"/></w:sectPr></w:pPr></w:p>';
    const paragraph = (text = '', { align = 'left', before = 0, after = 120, bold = false, page = false, size = 24 } = {}) =>
        `${page ? pageBreak : ''}<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="280" w:lineRule="exact"/><w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="${align}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/><w:color w:val="000000"/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
    const center = (text, options = {}) => paragraph(text, { align: 'center', ...options });
    const table = (rows, widths, { border = true, height = 0 } = {}) =>
        `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((sum, width) => sum + width, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(side => `<w:${side} w:val="${border ? 'single' : 'nil'}" w:sz="4" w:color="000000"/>`).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map(row => `<w:tr><w:trPr><w:cantSplit/>${height ? `<w:trHeight w:val="${height}" w:hRule="atLeast"/>` : ''}</w:trPr>${row.map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${cell || paragraph('', {after:0})}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
    const author = field(settings.students.join(', '));
    const teacher = field(settings.teacher);
    const university = page => [
        center('МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ', {page, after:0}),
        center('РЕСПУБЛИКИ КАЗАХСТАН'),
        center('Некоммерческое акционерное общество «Казахский национальный исследовательский технический университет имени К.И. Сатпаева»'),
        center(field(settings.institute)),
        center(field(settings.department)),
    ].join('');
    const approval = label => table([[
        paragraph('', {after:0}),
        paragraph(label, {bold:true}) + paragraph('Заведующий кафедрой', {after:0}) +
        paragraph(field(settings.department)) + paragraph(blank, {after:0}) + paragraph('ученая степень, звание', {size:20}) +
        paragraph('__________   ' + blank) + paragraph('подпись                    Ф.И.О.', {size:20}) +
        paragraph('«___» __________ 20___ г.'),
    ]], [4535,4536], {border:false});
    const signature = (label, name) => paragraph(label) +
        paragraph(blank, {after:0}) + paragraph('ученая степень, звание', {size:20}) +
        table([[paragraph('________', {after:0}) + paragraph('подпись', {size:20,after:0}),
            paragraph(name === blank ? '______________' : name, {after:0}) + paragraph('Ф.И.О.', {size:20,after:0})]], [1350,2865], {border:false}) +
        paragraph('«___» __________ 20___ г.');
    const city = before => center('Алматы ' + escape(settings.year), {before});
    const cover = university(false) +
        center(author, {before:1600}) +
        center(field(settings.topic), {before:700}) +
        center('ДИПЛОМНАЯ РАБОТА', {before:500, bold:true, size:28}) +
        center(field(settings.code), {before:450}) + city(6000);
    const title = university(true) + approval('ДОПУЩЕН К ЗАЩИТЕ') +
        center('ДИПЛОМНАЯ РАБОТА', {before:240, bold:true, size:28}) +
        center('На тему: «' + field(settings.topic) + '»', {before:200}) +
        center(field(settings.code), {before:200}) +
        paragraph('Выполнил   ' + author, {before:400}) +
        table([[signature('Рецензент', blank), signature('Научный руководитель', teacher)]], [4535,4536], {border:false}) + city(1800);
    const task = university(true) + center(field(settings.code)) + approval('УТВЕРЖДАЮ') +
        center('ЗАДАНИЕ', {before:200,bold:true}) +
        center('на выполнение дипломной работы', {bold:true}) +
        paragraph('Обучающемуся   ' + author) + paragraph('Тема: ' + field(settings.topic)) +
        paragraph('Утверждена приказом __________________ № ____ от «___» __________ 20___ г.') +
        paragraph('Срок сдачи законченной работы «___» __________ 20___ г.') +
        paragraph('Исходные данные к дипломной работе: ' + blank) +
        paragraph('Краткое содержание дипломной работы:') +
        paragraph('а) __________________________________________________') +
        paragraph('б) __________________________________________________') +
        paragraph('в) вопросы безопасности жизнедеятельности и охраны труда') +
        paragraph('г) расчет экономической эффективности разработки') +
        paragraph('Перечень графического материала (с точным указанием обязательных чертежей): представлены ____ слайдов презентации работы') +
        paragraph('Рекомендуемая основная литература: из ____ наименований');
    const schedule = center('ГРАФИК', {page:true,bold:true}) +
        center('подготовки дипломной работы (проекта)') +
        table([
            ['Наименование разделов, перечень разрабатываемых вопросов', 'Сроки представления научному руководителю', 'Примечание'].map(text => center(text, {size:22,after:0})),
            ...Array.from({length:4}, () => ['', '', '']),
        ], [4300,3000,1771], {height:620}) +
        center('Подписи', {before:400,bold:true}) +
        center('консультантов и нормоконтролера на законченную дипломную работу (проект) с указанием относящихся к ним разделов работы (проекта)') +
        table([
            ['Наименования разделов','Консультанты, И.О.Ф. (уч. степень, звание)','Дата подписания','Подпись'].map(text => center(text,{size:22,after:0,bold:true})),
            ...['Экономическая часть','Охрана труда','Нормоконтролер'].map(text => [paragraph(text,{size:22,after:0}),'','','']),
        ], [2500,3200,1700,1671], {height:600}) +
        paragraph('', {before:200,after:0}) +
        table([
            [paragraph('Научный руководитель'), paragraph('________'), paragraph(teacher)],
            [paragraph('Задание принял к исполнению обучающийся'), paragraph('________'), paragraph(author)],
        ], [4050,1350,3671], {border:false}) +
        paragraph('Дата «___» __________ 20___ г.');
    return cover + title + task + schedule;
}
