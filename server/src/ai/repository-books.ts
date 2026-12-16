import type { Book, BookLocation } from './library';

// Bibliography and coverage checked against the title pages and contents of the
// published books. Publication dates are those of the editions, not upload dates.
const pdf=(file:string)=>'https://repository.satbayev.university'+file;
const book=(id:string,discipline:string,year:number,description:string,file:string,locations:readonly BookLocation[],kind='Учебное издание'):Book=>
  ({id:'repository:'+id,discipline,year,description,url:pdf(file),kind,electronic:true,copies:0,locations});

// The printed page numbers in these two editions match the PDF page numbers.
export const mathematicsBooks = [
  book('satybaldiev-calculus', 'Математика I', 2016,
    'Сатыбалдиев О. С., Сулейменов З. И. Жоғары математика курсы. Алматы: ҚазҰТЗУ, 2016. 474 б. ISBN 978-601-228-941-1.',
    '/api/files/eifusnr6iuiwvypo0ayrthisy.pdf', [
      {section:'5.1', pages:'107–109', pdfPage:107, topics:['функции: основные определения','понятие функции','функция және оның графигі','definition of a function']},
      {section:'5.10', pages:'134–140', pdfPage:134, topics:['предел числовой последовательности','предел последовательности','сан тізбегінің шегі','limit of a sequence']},
      {section:'5.18', pages:'161–164', pdfPage:161, topics:['предел функции','функция шегі','limit of a function']},
      {section:'5.25', pages:'175–180', pdfPage:175, topics:['непрерывность функци','үзіліссіз функция','continuity of a function']},
      {section:'6.1', pages:'191–196', pdfPage:191, topics:['производная функции','определение производной','туындының анықтамасы','definition of the derivative']},
      {section:'7.3', pages:'215–218', pdfPage:215, topics:['теоремы дифференциального исчисления','теорема ролля','теоремы ролля','дифференциалдық есептеулердің негізгі теоремалары','mean value theorem']},
      {section:'8.1–8.5', pages:'226–232', pdfPage:226, topics:['производной к исследованию функци','исследование функции с помощью производной','туындыны функцияларды зерттеуге','curve sketching']},
      {section:'9.1–9.3', pages:'243–246', pdfPage:243, topics:['неопределенный интеграл','анықталмаған интеграл','indefinite integral']},
      {section:'9.4', pages:'247–252', pdfPage:247, topics:['методы интегрирования','интегрирование по частям','бөлшектеп интегралдау','integration by parts']},
      {section:'9.5–9.6', pages:'253–258', pdfPage:253, topics:['интегрирование рациональных','интегрирования рациональных','рационал функцияларды интегралдау','integration of rational functions']},
      {section:'10.1–10.2', pages:'263–268', pdfPage:263, topics:[' определенный интеграл',' анықталған интеграл түсінігі',' definite integral']},
      {section:'11.1–11.4', pages:'288–296', pdfPage:288, topics:['приложения определенного интеграла','применение определенного интеграла','анықталған интегралдың қолданулары','applications of the definite integral']},
      {section:'10.5', pages:'273–279', pdfPage:273, topics:['несобственн','меншіксіз интеграл','improper integral']},
      {section:'13.1', pages:'335–338', pdfPage:335, topics:['дифференциальных уравнений первого порядка','дифференциальные уравнения первого порядка','бірінші ретті дифференциалдық теңдеу','first-order differential equation']},
    ]),
  book('baibatshaev-sets', 'Математика I', 2013,
    'Байбатшаев М. Ш. Математические основы теории систем. Алматы: КазНТУ, 2013. 178 с. ISBN 978-601-228-510-9.',
    '/uploads/03990f3ae99160c4950b6940a.pdf', [
      {pages:'13', pdfPage:13, topics:['декартово произведение','декарттық көбейтінді','cartesian product']},
    ]),
];

export const historyBooks=[
  book('shulanbekova','Қазақстан тарихы',2013,
    'Шуланбекова Г. Қ. Оңтүстік Қазақстандағы Ресей империясының саяси-әкімшілік реформалары және оның зардаптары (ХІХ ғ. ІІ жартысы – ХХ ғ. басы): оқу құралы. Алматы: ҚазҰТУ, 2013. 182 б. ISBN 978-601-228-532-1.',
    '/api/files/e582e62431e1b64400ae1c202.pdf',
    [
      {section:'1.1',pages:'7–25',pdfPage:7,topics:['1865','временное положение о туркестанской','туркестанская область']},
      {section:'1.2',pages:'26–65',pdfPage:26,topics:['1867','1868','сырдарьинской област','сырдария облыс','түркістан генерал-губернатор','туркестанское генерал-губернатор']},
      {section:'2.1',pages:'66–102',pdfPage:66,topics:['1886','1891','отарлық реформ','колониальные реформ','колониальная администрация','царских административных реформ','реформы российской империи','реформ россии','imperial reforms','colonial reforms']},
    ]),
  book('davletova','История Казахстана',2008,
    'Давлетова Г. А. Экономическое и общественно-политическое развитие Казахстана во второй половине ХХ века: учебное пособие. Алматы: КазНТУ, 2008. 72 с. ISBN 978-601-228-019-7.',
    '/uploads/c717f460f2cb0fefa53ac1558.pdf',
    [
      {section:'1.1',pages:'5–16',pdfPage:6,topics:['великой отечественной войн','второй мировой войн','екінші дүниежүзілік соғыс','ұлы отан соғыс','world war ii']},
      {pages:'19–20',pdfPage:20,topics:['восстания кенесары','восстание кенесары','кенесары касымов','кенесары қасымұлы','kenesary kasymov']},
      {pages:'29–31',pdfPage:30,topics:['целин','тың игер','virgin lands']},
      {pages:'27–28',pdfPage:28,topics:['послевоенная промышленность','индустриялық және мәдени жетістіктер','postwar industry in kazakhstan']},
      {pages:'36–38',pdfPage:37,topics:['перестройк','қайта құру','perestroika']},
      {pages:'38–39',pdfPage:39,topics:['желтоқсан','декабрьские события','1986','jeltoqsan','zheltoksan']},
      {pages:'54–55',pdfPage:55,topics:['независимости республики казахстан','государственности и внешняя политика','қазақстанның тәуелсіздігі','тәуелсіз қазақстан','kazakhstan’s independence','independence of kazakhstan']},
    ]),
  book('karamendina-history','Қазақстан тарихы',2012,
    'Карамендина М. Ө. Қазақ тілі: оқу құралы. Алматы: ҚазҰТУ, 2012. 206 б. ISBN 978-601-228-338-9.',
    '/api/files/d51da52cb6e4e90cad7c72b00.pdf',
    [
      {pages:'88',pdfPage:88,topics:['сакская культура','сакского периода','сакские племена','сакские курганы','сақ тайпалар','сақ мәдениет','сақтар мен ғұндардың','saka culture']},
      {pages:'110',pdfPage:110,topics:['руническая письменность','древнетюркской письменности','тюркский каганат','көне түркі жаз','түркі қағанаты','orkhon inscriptions']},
    ]),
  book('tursynova-history','Қазақстан тарихы',2011,
    'Тұрсынова Г. Т. Жалпы қазақ тілі: оқу құралы. Алматы: ҚазҰТУ, 2011. 361 б. ISBN 978-601-228-290-0.',
    '/uploads/3d6a7b991612e3f299ee7d25e.pdf',
    [
      {pages:'54–56',pdfPage:55,topics:['образования казахского ханства','основание казахского ханства','жанибека и керея','қазақ хандығының құрыл','қазақ хандығының негіз','founding of the kazakh khanate']},
      {pages:'62–63',pdfPage:63,topics:['ақтабан шұбырынды','джунгарская агресси','джугарская агресси','джунгарское нашествие','жоңғар шабуыл','dzungar invasion']},
      {pages:'75',pdfPage:76,topics:['степного права','касым хан','қасым ханның қасқа жолы','қасым салған қасқа жол','есім салған ескі жол','жеті жарғы','steppe law']},
      {pages:'146',pdfPage:147,topics:['движения «алаш','партии «алаш','движение алаш','алаш автономия','алаш қозғалыс','алаш партия','алаш» партия','alash movement']},
      {pages:'160–161',pdfPage:161,topics:['шелкового пути','шелковый путь','жібек жолы','silk road']},
    ]),
];

export const kazakhBooks=[
  book('tursynova-ryskeldieva','Қазақ тілі',2012,
    'Тұрсынова Г. Т., Рыскелдиева Г. Д. Қазақ тілі. Алматы: ҚазҰТУ, 2012. 169 б. ISBN 978-601-228-350-1.',
    '/uploads/3d6a7b991612e3f299ee7d294.pdf',[
      {pages:'9',pdfPage:9,topics:['үндестік заңы','сингармонизм','vowel harmony']},
      {pages:'43–45',pdfPage:43,topics:['септелу','септік жалғау','склонение существительных','noun declension']},
      {pages:'25–26',pdfPage:25,topics:['сын есім','прилагательных','degrees of comparison']},
      {pages:'28–29',pdfPage:28,topics:['есімдік','местоимени','pronouns']},
      {pages:'33–35',pdfPage:33,topics:['етістік және оның шақтары','етістіктің шақ','времена глагола','verb tenses']},
      {pages:'38–39',pdfPage:38,topics:['үстеу','наречи','adverbs']},
      {pages:'56–59',pdfPage:56,topics:['салалас құрмалас','сложносочинен','compound sentences']},
      {pages:'59–63',pdfPage:59,topics:['сабақтас құрмалас','сложноподчинен','complex sentences']},
    ]),
  book('karamendina-grammar','Қазақ тілі',2012,
    'Карамендина М. Ө. Қазақ тілі. Алматы: ҚазҰТУ, 2012. 206 б. ISBN 978-601-228-338-9.',
    '/api/files/d51da52cb6e4e90cad7c72b00.pdf',[
      {pages:'44',pdfPage:44,topics:['төл сөз','төлеу сөз','прямая речь','direct speech']},
    ]),
  book('zhaksylykova','Қазақ тілі',2016,
    'Жақсылықова К. Б. Қазақ тілі: ақпараттық-телекоммуникациялық технологиялар саласы мамандықтары бойынша оқитын студенттер үшін. Алматы, 2016. 295 б. ISBN 978-601-323-011-5.',
    '/api/files/ie3otdqe7xd0fvponxvwq6z4t.pdf',[
      {section:'1.1',pages:'7–13',pdfPage:7,topics:['жай сөйлем','простое предложен','simple sentence','техникалық кәсіптік білім']},
      {section:'1.2',pages:'14–20',pdfPage:14,topics:['хабарлы сөйлем','повествовательные предложен','declarative sentence']},
      {section:'1.3',pages:'21–27',pdfPage:21,topics:['сұраулы сөйлем','вопросительные предложен','interrogative sentence']},
      {section:'2.1',pages:'28–31',pdfPage:28,topics:['есептеуіш техник','вычислительная техник','вычислительных машин','бұйрықты сөйлем','побудительн','imperative sentence']},
      {section:'2.2',pages:'32–36',pdfPage:32,topics:['арифмометр','лепті сөйлем','восклицательн','exclamatory sentence']},
      {section:'3.1',pages:'43–47',pdfPage:43,topics:['eniac','толымды сөйлем','толымсыз сөйлем','неполные предложен']},
      {pages:'211–213',pdfPage:211,topics:['телекоммуникациялық технологиялар саласындағы кәсіби термин','телекоммуникация желілері','telecommunications terminology']},
    ]),
  book('tursynova','Қазақ тілі',2011,
    'Тұрсынова Г. Т. Жалпы қазақ тілі: оқу құралы. Алматы: ҚазҰТУ, 2011. 361 б. ISBN 978-601-228-290-0.',
    '/api/files/3d6a7b991612e3f299ee7d25e.pdf',[
      {pages:'84–85',pdfPage:85,topics:['сын есім','имя прилагательное','имена прилагательн','adjective']},
    ]),
];

export const databaseBooks=[
  book('abdullina','Базы данных',2015,
    'Абдуллина В. З. Базы данных в информационных системах: учебник. Алматы: КазНТУ, 2015. 288 с. ISBN 978-601-228-798-1.',
    '/api/files/rzx7sguvp2o6bvb8udpdjmrnh.pdf',
    [
      {section:'2.2',pages:'38–39',pdfPage:36,topics:['реляционная модель','реляционной модели','реляциялық модель','relational model']},
      {section:'2.3',pages:'39–44',pdfPage:37,topics:['нормализац','қалыпқа келтір','normaliz','normalis']},
      {section:'2.6',pages:'50–56',pdfPage:48,topics:['язык sql','основы sql','оператор select','ddl','dml','базовые запросы','құрылымдалған сұраныс','sql basics','sql syntax','create table','создание индексов']},
    ]),
  book('aitkhozhaeva','Базы данных',2002,
    'Айтхожаева Е. Ж. Системы баз данных: учебник. Алматы: КазНТУ, 2002. 226 с. ISBN 9965-585-43-1.',
    '/uploads/f242949009990fd2d3aaa3e1c.pdf',
    [
      {section:'1.2',pages:'7–8',pdfPage:7,topics:['архитектура баз данных','архитектура серверных баз','информационная модель баз','деректер қорының архитектура','database architecture']},
      {section:'1.4',pages:'16',pdfPage:16,topics:['классификация систем баз данных','архитектуру серверных баз данных','уровни архитектуры баз данных','дерекқор жүйелерінің жіктелуі','classification of database systems','database architecture tiers']},
      {pages:'18',pdfPage:18,topics:['архитектура клиент-сервер','клиент-серверная архитектура','клиент-сервер архитектурасы','client-server database architecture']},
      {pages:'44–45',pdfPage:44,topics:['acid','управление транзакци','атомарность транзакци','транзакции в базах данных','транзакцияларды басқару','transaction management']},
      {pages:'60–61',pdfPage:60,topics:['шифрование данных','криптографической защиты баз','деректерді шифрлау','database encryption','data encryption']},
      {pages:'69–70',pdfPage:69,topics:['хранимых процедур','хранимые процедуры','триггеры','сақталатын процедура','stored procedures','database triggers']},
      {pages:'77–78',pdfPage:77,topics:['проектирование баз данных','концептуальное проектирование','логическое проектирование','логической схемы данных','деректер қорын жобалау','дерекқорды логикалық жобалау','database design','conceptual modelling']},
      {pages:'127',pdfPage:127,topics:['подзапрос','объединение выборок','ішкі сұраныстар','sql subqueries','nested select']},
      {pages:'148',pdfPage:148,topics:['репликация и высокая доступность','репликации данных','репликация баз данных','деректерді репликациялау','database replication','data replication']},
      {section:'8.7',pages:'152–154',pdfPage:152,topics:['администратор баз данных','администратора баз данных','настройка учетных запис','ролевой модели доступа','роли и права доступа в субд','назначение и отзыв прав','управление привилегиями','рөлдер мен құқықтар','database access controls','database administration']},
      {section:'8.7',pages:'154',pdfPage:154,topics:['мониторинг производительности','мониторинг выполнения запросов','индексы и оптимизация','запросов и индексов','сұраныстардың өнімділігін бақылау','performance monitoring','query monitoring']},
      {section:'8.7',pages:'154–155',pdfPage:154,topics:['резервное копирование','дифференциального и лог','резервтік көшір','database backup','backup and recovery']},
    ]),
  book('sovet-kokkoz','Защита баз данных',2021,
    'Совет Е. Г., Коккоз М. М. Защита данных веб-приложений от внутренних угроз // Вестник КазНИТУ. 2021. № 4. С. 41–46. DOI: 10.51301/vest.su.2021.i4.06.',
    '/uploads/e957720ce7fd22f8590729180.pdf',
    [
      {pages:'43',pdfPage:3,topics:['аудит действий пользователей','аудит безопасности серверных субд','комплексный аудит безопасности','аудит доступа','ограничение привилегий','пайдаланушы әрекеттерінің аудиті','user activity auditing','security auditing','privilege restriction']},
    ],'Научная статья'),
];
