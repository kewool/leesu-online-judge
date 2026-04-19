#!/bin/sh -eu

cd /domjudge-src/domjudge*
chown -R domjudge: .
# Source tarballs produced on Windows lose executable bits. Restore them for
# scripts that are invoked directly by make.
find . -type f -exec sh -c 'for f do if [ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ]; then chmod +x "$f"; fi; done' sh {} +
# If we used a local source tarball, it might not have been built yet
sudo -u domjudge make configure
sudo -u domjudge ./configure --with-baseurl=http://localhost/ --disable-domserver-build --with-install-method=docker

echo "default	http://localhost/api	dummy	dummy" | sudo -u domjudge tee etc/restapi.secret > /dev/null

sudo -u domjudge make judgehost
make install-judgehost
