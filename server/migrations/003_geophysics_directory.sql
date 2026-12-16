-- Демо-назначения преподавателя могут относиться к сейсмологии.
-- Справочник института и кафедры нужен для корректного владельца документа.
INSERT INTO institutes (code, name_ru, name_kk, name_en)
VALUES ('IGOG', 'Институт геологии и нефтегазового дела им. К. Турысова',
        'Қ. Тұрысов атындағы Геология және мұнай-газ ісі институты',
        'K. Turysov Institute of Geology and Oil and Gas Business')
ON CONFLICT (code) DO NOTHING;

INSERT INTO departments (code, institute_id, name_ru, name_kk, name_en)
SELECT 'GPH', id, 'Кафедра «Геофизика и сейсмология»',
       '«Геофизика және сейсмология» кафедрасы',
       'Department of Geophysics and Seismology'
FROM institutes WHERE code = 'IGOG'
ON CONFLICT (code) DO NOTHING;
