CREATE TABLE tickets (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    title VARCHAR(90) NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO tickets (title, completed) VALUES
('确认样品间照明时间', FALSE),
('核对周末场地预约', FALSE),
('补充访客登记卡', TRUE);
