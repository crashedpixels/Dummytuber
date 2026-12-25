// The Dummy panel (Docks > Dummy). DummyTuber says which buttons it has; this draws them and sends back what was pressed,
// so new buttons don't need a new plugin.
#include "link.hpp"
#include <obs-frontend-api.h>
#include <obs-module.h>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLabel>
#include <QLayout>
#include <QPointer>
#include <QPushButton>
#include <QScrollArea>
#include <QTimer>
#include <QToolButton>
#include <QVBoxLayout>
#include <memory>
#include <thread>

namespace {

// Buttons side by side, wrapping to the panel's width
class Flow : public QLayout {
public:
	using QLayout::QLayout;
	~Flow() override
	{
		while (QLayoutItem *i = takeAt(0))
			delete i;
	}
	void addItem(QLayoutItem *i) override { items.append(i); }
	int count() const override { return (int)items.size(); }
	QLayoutItem *itemAt(int i) const override { return items.value(i); }
	QLayoutItem *takeAt(int i) override { return i >= 0 && i < items.size() ? items.takeAt(i) : nullptr; }
	Qt::Orientations expandingDirections() const override { return {}; }
	bool hasHeightForWidth() const override { return true; }
	int heightForWidth(int width) const override { return place(QRect(0, 0, width, 0), false); }
	QSize sizeHint() const override { return minimumSize(); }
	QSize minimumSize() const override
	{
		int height = 0;
		for (QLayoutItem *i : items)
			height = qMax(height, i->minimumSize().height());
		return QSize(80, height);
	}
	void setGeometry(const QRect &r) override
	{
		QLayout::setGeometry(r);
		place(r, true);
	}

private:
	int place(const QRect &r, bool move) const
	{
		const int gap = 4;
		int x = r.x(), y = r.y(), row = 0;
		for (QLayoutItem *i : items) {
			const QSize s = i->sizeHint().boundedTo(QSize(qMax(1, r.width()), QWIDGETSIZE_MAX));
			if (x > r.x() && x + s.width() > r.right() + 1) {
				x = r.x();
				y += row + gap;
				row = 0;
			}
			if (move)
				i->setGeometry(QRect(QPoint(x, y), s));
			x += s.width() + gap;
			row = qMax(row, s.height());
		}
		return y + row - r.y();
	}
	QList<QLayoutItem *> items;
};

class Panel : public QWidget {
public:
	Panel()
	{
		QVBoxLayout *all = new QVBoxLayout(this);
		all->setContentsMargins(4, 4, 4, 4);
		QScrollArea *scroll = new QScrollArea;
		scroll->setWidgetResizable(true);
		scroll->setFrameShape(QFrame::NoFrame);
		scroll->setHorizontalScrollBarPolicy(Qt::ScrollBarAlwaysOff);
		QWidget *inside = new QWidget;
		sections = new QVBoxLayout(inside);
		sections->setContentsMargins(0, 0, 0, 0);
		sections->addStretch();
		scroll->setWidget(inside);
		all->addWidget(scroll, 1);
		said = new QLabel;
		said->setWordWrap(true);
		all->addWidget(said);
		quiet.setSingleShot(true);
		connect(&quiet, &QTimer::timeout, said, [this] { said->clear(); });
		show_connected(false);
		reader = std::thread([this] { read(); });
	}
	~Panel() override
	{
		link.stop();
		reader.join();
	}

	QSize sizeHint() const override { return QSize(320, 420); }

private:
	void read() // its own thread
	{
		while (!link.stopping()) {
			if (link.open("dummytuber-panel", "")) {
				QMetaObject::invokeMethod(this, [this] { show_connected(true); }, Qt::QueuedConnection);
				std::string line;
				while (link.read_line(line)) {
					const QJsonObject o = QJsonDocument::fromJson(QByteArray::fromStdString(line)).object();
					QMetaObject::invokeMethod(this, [this, o] { heard(o); }, Qt::QueuedConnection);
				}
				link.close_socket();
				if (!link.stopping())
					QMetaObject::invokeMethod(this, [this] { show_connected(false); }, Qt::QueuedConnection);
			}
			link.pause();
		}
	}
	void heard(const QJsonObject &o)
	{
		if (o.contains("panel"))
			show_sections(o["panel"].toObject()["sections"].toArray());
		if (o.contains("said")) {
			said->setText(o["said"].toString());
			quiet.start(o["ok"].toBool() ? 3000 : 8000);
		}
	}
	void show_connected(bool yes)
	{
		quiet.stop();
		said->setText(yes ? "" : "Start DummyTuber to use this panel.");
		if (!yes)
			show_sections({});
	}
	void show_sections(const QJsonArray &list)
	{
		// the same buttons as before: only update them, so nothing jumps while you press
		QStringList names;
		for (const auto &s : list) {
			names << "# " + s.toObject()["title"].toString();
			for (const auto &b : s.toObject()["buttons"].toArray())
				names << b.toObject()["label"].toString() + (b.toObject().contains("on") ? "*" : "");
		}
		if (names != shown) {
			shown = names;
			build(list);
		}
		int n = 0;
		for (const auto &s : list)
			for (const auto &v : s.toObject()["buttons"].toArray()) {
				const QJsonObject o = v.toObject();
				QPushButton *b = buttons[n];
				acts[n++] = QJsonDocument(o["act"].toObject()).toJson(QJsonDocument::Compact).toStdString() + "\n";
				b->setChecked(o["on"].toBool());
			}
	}
	void build(const QJsonArray &list)
	{
		while (sections->count() > 1) {   // all but the stretch
			QLayoutItem *i = sections->takeAt(0);
			i->widget()->deleteLater();
			i->widget()->hide();
			delete i;
		}
		buttons.clear();
		acts.clear();
		for (const auto &v : list) {
			const QJsonObject s = v.toObject();
			const QString title = s["title"].toString();
			QToolButton *head = new QToolButton;
			head->setText(title);
			head->setToolButtonStyle(Qt::ToolButtonTextBesideIcon);
			head->setAutoRaise(true);
			head->setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Fixed);
			QWidget *body = new QWidget;
			Flow *flow = new Flow(body);
			for (const auto &w : s["buttons"].toArray()) {
				const QJsonObject o = w.toObject();
				QPushButton *b = new QPushButton(o["label"].toString().replace("&", "&&"));
				b->setToolTip(o["label"].toString()); // a narrow panel cuts long names off
				b->setCheckable(o.contains("on"));
				const size_t n = buttons.size();
				connect(b, &QPushButton::clicked, this, [this, b, n] {
					if (b->isCheckable())
						b->setChecked(!b->isChecked()); // DummyTuber says when it's really on
					link.write(acts[n]);
				});
				buttons.push_back(b);
				acts.emplace_back();
				flow->addWidget(b);
			}
			const auto fold = [this, head, body, title] {
				const bool closed = folded.contains(title);
				head->setArrowType(closed ? Qt::RightArrow : Qt::DownArrow);
				body->setVisible(!closed);
			};
			connect(head, &QToolButton::clicked, this, [this, title, fold] {
				if (!folded.removeOne(title))
					folded << title;
				fold();
			});
			sections->insertWidget(sections->count() - 1, head);
			sections->insertWidget(sections->count() - 1, body);
			fold();
		}
	}

	Link link;
	std::thread reader;
	QVBoxLayout *sections;
	QLabel *said;
	QTimer quiet;
	QStringList shown, folded;
	std::vector<QPushButton *> buttons;
	std::vector<std::string> acts;
};

QPointer<QWidget> panel;

} // namespace

void add_panel()
{
	panel = new Panel;
	if (!obs_frontend_add_dock_by_id("dummytuber_panel", "Dummy", panel))
		delete panel;
}

// OBS usually deletes the panel with its window; if not, its thread must end before the plugin is unloaded
void drop_panel()
{
	delete panel;
}
