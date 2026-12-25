#include "link.hpp"
#include <obs-module.h>
#include <util/platform.h>
#include <arpa/inet.h>
#include <chrono>
#include <cstring>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/socket.h>
#include <unistd.h>

bool Link::open(const std::string &what, const std::string &query)
{
	// DummyTuber writes its port and this plugin's key here when it installs the plugin and every time it starts
	char *file = obs_module_file("link.json");
	if (!file)
		return false;
	obs_data_t *data = obs_data_create_from_json_file(file);
	bfree(file);
	if (!data)
		return false;
	const int port = (int)obs_data_get_int(data, "port");
	const std::string key = obs_data_get_string(data, "key");
	obs_data_release(data);

	const int s = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
	if (s < 0)
		return false;
	{
		std::lock_guard<std::mutex> hold(lock);
		if (stopped) {
			::close(s);
			return false;
		}
		fd = s;
		buffered.clear();
	}
	sockaddr_in to{};
	to.sin_family = AF_INET;
	to.sin_port = htons((uint16_t)port);
	to.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	const int one = 1;
	setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
	timeval wait{5, 0};                       // for the answer only
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &wait, sizeof(wait));
	const std::string request = "GET /obs-plugin" + query + " HTTP/1.1\r\nHost: 127.0.0.1:" + std::to_string(port) +
				    "\r\nConnection: Upgrade\r\nUpgrade: " + what + "\r\nX-DummyTuber-Key: " + key + "\r\n\r\n";
	std::string line;
	bool ok = connect(s, (sockaddr *)&to, sizeof(to)) == 0 && write(request) && read_line(line) &&
		  line.find(" 101 ") != std::string::npos;
	while (ok && read_line(line) && !line.empty() && line != "\r")
		;
	ok = ok && line == "\r";
	wait.tv_sec = 0;
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &wait, sizeof(wait));
	if (!ok)
		close_socket();
	return ok;
}

bool Link::read(void *into, size_t bytes)
{
	char *at = (char *)into;
	const size_t have = std::min(bytes, buffered.size());
	memcpy(at, buffered.data(), have);
	buffered.erase(0, have);
	for (size_t done = have; done < bytes;) {
		const ssize_t n = recv(fd, at + done, bytes - done, 0);
		if (n < 0 && errno == EINTR)
			continue;
		if (n <= 0)
			return false;
		done += (size_t)n;
	}
	return true;
}

bool Link::read_line(std::string &line)
{
	for (;;) {
		const size_t end = buffered.find('\n');
		if (end != std::string::npos) {
			line = buffered.substr(0, end);
			buffered.erase(0, end + 1);
			return true;
		}
		char more[4096];
		const ssize_t n = recv(fd, more, sizeof(more), 0);
		if (n < 0 && errno == EINTR)
			continue;
		if (n <= 0 || buffered.size() > 4 * 1024 * 1024)
			return false;
		buffered.append(more, (size_t)n);
	}
}

bool Link::write(const std::string &text)
{
	std::lock_guard<std::mutex> hold(lock);
	return fd >= 0 && send(fd, text.data(), text.size(), MSG_NOSIGNAL | MSG_DONTWAIT) == (ssize_t)text.size();
}

void Link::close_socket()
{
	std::lock_guard<std::mutex> hold(lock);
	if (fd >= 0)
		::close(fd);
	fd = -1;
}

void Link::interrupt()
{
	std::lock_guard<std::mutex> hold(lock);
	if (fd >= 0)
		shutdown(fd, SHUT_RDWR);
}

void Link::stop()
{
	{
		std::lock_guard<std::mutex> hold(lock);
		stopped = true;
	}
	interrupt();
	wake.notify_all();
}

bool Link::stopping()
{
	std::lock_guard<std::mutex> hold(lock);
	return stopped;
}

void Link::pause()
{
	std::unique_lock<std::mutex> hold(lock);
	wake.wait_for(hold, std::chrono::seconds(1), [this] { return stopped; });
}
