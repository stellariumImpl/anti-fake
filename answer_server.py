import json
import os
import threading
from pathlib import Path

from flask import Flask, jsonify, request


app = Flask(__name__)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(exist_ok=True)
FILE = DATA_DIR / "answer_record.json"

# Flask 可能同时处理多个保存请求。读-改-写必须作为一个整体执行，避免丢失计数。
DATA_LOCK = threading.Lock()


def empty_data():
    return {"correct": [], "wrong": []}


def load_data():
    if not FILE.exists():
        return empty_data()

    data = json.loads(FILE.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("answer_record.json 顶层必须是 JSON 对象")

    # 兼容旧文件缺失分组的情况；分组类型错误则拒绝覆盖原数据。
    for group in ("correct", "wrong"):
        data.setdefault(group, [])
        if not isinstance(data[group], list):
            raise ValueError(f"{group} 必须是数组")
    return data


def save_data(data):
    """先写临时文件再原子替换，避免程序中断时留下半个 JSON。"""
    temp_file = FILE.with_suffix(".json.tmp")
    temp_file.write_text(
        json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(temp_file, FILE)


def find_question(items, question):
    """仅在指定集合内去重。异常的旧条目不应导致整次保存失败。"""
    return next(
        (
            item
            for item in items
            if isinstance(item, dict) and item.get("question") == question
        ),
        None,
    )


def safe_count(value):
    """旧数据无字段、为 null 或被手工改坏时，都从 0 继续计数。"""
    if isinstance(value, bool):
        return 0
    try:
        value = int(value)
    except (TypeError, ValueError):
        return 0
    return max(value, 0)


def total_attempts(items, count_field):
    return sum(
        safe_count(item.get(count_field))
        for item in items
        if isinstance(item, dict)
    )


def response_stats(data, status, question=None):
    result = {
        "status": status,
        # 保留原有字段语义：这三个值是去重后的题目数。
        "correct": len(data["correct"]),
        "wrong": len(data["wrong"]),
        "total": len(data["correct"]) + len(data["wrong"]),
        # 新增累计值。旧题没有字段时按 0 计。
        "correctAttempts": total_attempts(data["correct"], "correctCount"),
        "wrongAttempts": total_attempts(data["wrong"], "wrongCount"),
    }
    if question is not None:
        correct_item = find_question(data["correct"], question) or {}
        wrong_item = find_question(data["wrong"], question) or {}
        result["questionStats"] = {
            "correctCount": safe_count(correct_item.get("correctCount")),
            "wrongCount": safe_count(wrong_item.get("wrongCount")),
        }
    return jsonify(result)


@app.route("/save", methods=["POST"])
def save():
    item = request.get_json(silent=True)
    if not isinstance(item, dict):
        return jsonify({"status": "error", "message": "请求体必须是 JSON 对象"}), 400

    question = item.get("question")
    if not isinstance(question, str) or not question.strip():
        return jsonify({"status": "error", "message": "question 不能为空"}), 400
    question = question.strip()

    # 严格要求布尔值，避免字符串 "false" 被 Python 当作真值。
    is_correct = item.get("correct")
    if not isinstance(is_correct, bool):
        return jsonify({"status": "error", "message": "correct 必须是布尔值"}), 400

    group = "correct" if is_correct else "wrong"
    count_field = "correctCount" if is_correct else "wrongCount"

    try:
        with DATA_LOCK:
            data = load_data()
            existing = find_question(data[group], question)

            if existing is not None:
                # 同一集合内不新增重复题，只累加本集合的次数。
                existing[count_field] = safe_count(existing.get(count_field)) + 1
                existing["lastTime"] = item.get("time")
                status = "counted"
                saved_item = existing
            else:
                saved_item = dict(item)
                saved_item["question"] = question
                saved_item[count_field] = 1
                saved_item["index"] = len(data["correct"]) + len(data["wrong"])
                data[group].append(saved_item)
                status = "ok"

            save_data(data)
            return response_stats(data, status, question)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        app.logger.exception("保存答题记录失败")
        return jsonify({"status": "error", "message": str(exc)}), 500


@app.route("/stats", methods=["GET"])
def stats():
    try:
        with DATA_LOCK:
            data = load_data()
            return response_stats(data, "ok")
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        app.logger.exception("读取答题统计失败")
        return jsonify({"status": "error", "message": str(exc)}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)
