UPDATE users
SET email = CASE WHEN email = 'boranovamir@vizamed-plus.kz' THEN 'boranov@vizamed-plus.kz' ELSE email END,
    teacher_profile = CASE
      WHEN teacher_profile->>'email' = 'boranovamir@vizamed-plus.kz'
      THEN jsonb_set(teacher_profile, '{email}', '"boranov@vizamed-plus.kz"')
      ELSE teacher_profile
    END
WHERE login_name IN ('teacher1', 'teacher2', 'teacher3', 'teacher4', 'teacher5')
  AND (email = 'boranovamir@vizamed-plus.kz' OR teacher_profile->>'email' = 'boranovamir@vizamed-plus.kz');
