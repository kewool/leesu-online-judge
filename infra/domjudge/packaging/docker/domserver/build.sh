#!/bin/sh -eu

cd /domjudge-src/domjudge*
chown -R domjudge: .
# Source tarballs produced on Windows lose executable bits. Restore them for
# scripts that are invoked directly by make.
find . -type f -exec sh -c 'for f do if [ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ]; then chmod +x "$f"; fi; done' sh {} +
# If we used a local source tarball, it might not have been built yet
sudo -u domjudge make dist
sudo -u domjudge ./configure --with-baseurl=http://localhost/ --disable-judgehost-build --with-install-method=docker

# Passwords should not be included in the built image. We create empty files here to prevent passwords from being generated.
sudo -u domjudge touch etc/dbpasswords.secret etc/restapi.secret etc/symfony_app.secret etc/initial_admin_password.secret

sudo -u domjudge make domserver docs
make install-domserver install-docs

# Remove installed password files
rm /opt/domjudge/domserver/etc/*.secret
