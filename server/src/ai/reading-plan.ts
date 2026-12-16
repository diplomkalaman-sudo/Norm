import type { SyllabusForm, WeekPlan } from '../../../syllabus/ai';

// Course codes from the 2025 and 2026 curricula. Each topic is covered by
// an identified section of a publication in the university repository.
const databaseTopics = [
  ['Классификация систем баз данных', 'Дерекқор жүйелерінің жіктелуі', 'Classification of database systems'],
  ['Архитектура клиент-сервер в СУБД', 'Дерекқордың клиент-сервер архитектурасы', 'Client-server database architecture'],
  ['Логическое проектирование базы данных', 'Дерекқорды логикалық жобалау', 'Logical database design'],
  ['Реляционная модель и ключи таблиц', 'Реляциялық модель және кесте кілттері', 'Relational model and table keys'],
  ['Нормализация таблиц', 'Кестелерді қалыпқа келтіру', 'Table normalization'],
  ['Основы SQL и оператор SELECT', 'Құрылымдалған сұраныстар тілі және SELECT', 'SQL basics and SELECT'],
  ['Подзапросы и объединение выборок SQL', 'Ішкі сұраныстар және нәтижелерді біріктіру', 'SQL subqueries and result sets'],
  ['Управление транзакциями и ACID', 'Транзакцияларды басқару және ACID', 'Transaction management and ACID'],
  ['Роли и права доступа в СУБД', 'Дерекқордағы рөлдер мен құқықтар', 'Database access controls and roles'],
  ['Шифрование данных в СУБД', 'Деректерді шифрлау', 'Database encryption'],
  ['Резервное копирование баз данных', 'Дерекқорды резервтік көшіру', 'Database backup'],
  ['Хранимые процедуры и триггеры', 'Сақталатын процедуралар мен триггерлер', 'Stored procedures and database triggers'],
  ['Публикации и подписки при репликации данных', 'Деректерді репликациялау, жарияланым және жазылым', 'Database replication, publications and subscriptions'],
  ['Мониторинг производительности и индексы', 'Сұраныстардың өнімділігін бақылау және индекстер', 'Performance monitoring and indexes'],
  ['Аудит действий пользователей и ограничение привилегий', 'Пайдаланушы әрекеттерінің аудиті және құқықтарды шектеу', 'User activity auditing and privilege restriction'],
] as const;

const labels = {
  ru: { practice: 'Разобрать на примере', lab: 'Проверить на учебной базе', study: 'Подготовить разбор темы', exam: 'Письменный экзамен' },
  kk: { practice: 'Мысалмен талдау', lab: 'Оқу дерекқорында тексеру', study: 'Тақырыпты талдауға дайындалу', exam: 'Жазбаша емтихан' },
  en: { practice: 'Analyse a worked example', lab: 'Verify using a training database', study: 'Prepare a topic analysis', exam: 'Written exam' },
};

export function repositoryReadingPlan(form: SyllabusForm): { weeks: WeekPlan[]; examType: string } | undefined {
  const databaseCourse = /^(?:SEC551|CSE809)$/i.test(form.code) ||
    /проектирование и защита серверных (?:баз данных|бд)|server database design and security|designing and protecting server databases|серверлік дерек(?:тер базасын|қорларды) жобалау ж[әə]не қорғау/iu.test(form.discipline);
  if (!databaseCourse || form.notes.trim()) return;
  const locale = { ru: 0, kk: 1, en: 2 }[form.language];
  const { practice, lab, study, exam } = labels[form.language];
  const weeks = databaseTopics.map((titles, index): WeekPlan => {
    const topic = titles[locale];
    return {
      lecture: form.hasLecture === false ? '' : topic,
      practice: form.hasPractice ? `${practice}: ${topic}` : '',
      lab: form.hasLab ? `${lab}: ${topic}` : '',
      selfStudy: form.hasSelfStudy === false ? '' : `${study}: ${topic}`,
      deadline: String(index + 1),
      literature: '',
    };
  });
  return { weeks, examType: exam };
}
